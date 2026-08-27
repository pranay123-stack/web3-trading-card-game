// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {ERC1155Holder} from "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";

/**
 * @title CardMarketplace
 * @notice Fixed-price, escrowed, partially-fillable listings for AetherForge cards.
 *
 * @dev Three design decisions carry this contract:
 *
 *      **Escrow, not approvals.** Listing transfers the cards into this
 *      contract. The alternative — hold an approval and pull on purchase — lets
 *      a seller list cards, move them elsewhere, and leave a listing that
 *      reverts on purchase: the buyer pays gas to discover the lie and the
 *      indexer's view of the market is permanently wrong. Escrow costs the
 *      seller one extra transfer and makes every visible listing fillable.
 *
 *      **Pull payments.** `buy` credits balances rather than forwarding ETH
 *      inline. A seller contract that reverts on receive would otherwise be
 *      able to brick its own sales and burn the buyer's gas; worse, a seller
 *      could grief specific buyers by reverting conditionally. Everyone
 *      withdraws their own funds when they choose.
 *
 *      **Fees are computed per fill, from the listing's stored unit price.**
 *      The fee rate is read at purchase time but bounded by `MAX_FEE_BPS`, and
 *      a fee change cannot be applied retroactively to escrowed goods in any
 *      way that exceeds that ceiling.
 */
contract CardMarketplace is ERC1155Holder, ReentrancyGuard, Pausable, Ownable2Step {
    using Address for address payable;

    // -----------------------------------------------------------------------
    // Types
    // -----------------------------------------------------------------------

    struct Listing {
        address seller;
        uint256 cardId;
        /// @notice Copies still escrowed and available.
        uint256 amount;
        /// @notice Price in wei for one copy.
        uint256 unitPrice;
        /// @notice Zero means the listing never expires.
        uint64 expiresAt;
        bool active;
    }

    // -----------------------------------------------------------------------
    // Storage
    // -----------------------------------------------------------------------

    /// @notice The only collection this marketplace will trade.
    IERC1155 public immutable collection;

    /// @notice Fee ceiling in basis points. Immutable so no owner can ever exceed it.
    uint96 public constant MAX_FEE_BPS = 1000; // 10%
    uint96 public constant BPS_DENOMINATOR = 10_000;

    uint96 public feeBps;
    address public feeRecipient;

    uint256 public nextListingId = 1;
    mapping(uint256 listingId => Listing) private _listings;

    /// @notice Withdrawable proceeds, in wei.
    mapping(address account => uint256 amount) public proceeds;

    // -----------------------------------------------------------------------
    // Events
    // -----------------------------------------------------------------------

    event Listed(
        uint256 indexed listingId,
        address indexed seller,
        uint256 indexed cardId,
        uint256 amount,
        uint256 unitPrice,
        uint64 expiresAt
    );
    event Purchased(
        uint256 indexed listingId,
        address indexed buyer,
        address indexed seller,
        uint256 cardId,
        uint256 amount,
        uint256 totalPrice,
        uint256 fee
    );
    event ListingCancelled(uint256 indexed listingId, address indexed seller, uint256 amountReturned);
    event ProceedsWithdrawn(address indexed account, uint256 amount);
    event FeeUpdated(uint96 feeBps, address feeRecipient);

    // -----------------------------------------------------------------------
    // Errors
    // -----------------------------------------------------------------------

    error ZeroAddress();
    error ZeroAmount();
    error ZeroPrice();
    error ListingNotFound(uint256 listingId);
    error ListingInactive(uint256 listingId);
    error ListingExpired(uint256 listingId);
    error NotSeller(address caller, address seller);
    error CannotBuyOwnListing();
    error InsufficientListingAmount(uint256 available, uint256 requested);
    error IncorrectPayment(uint256 expected, uint256 provided);
    error FeeTooHigh(uint96 feeBps);
    error NothingToWithdraw();
    error ExpiryInPast(uint64 expiresAt);

    // -----------------------------------------------------------------------
    // Construction
    // -----------------------------------------------------------------------

    constructor(address collection_, address feeRecipient_, uint96 feeBps_, address owner_) Ownable(owner_) {
        if (collection_ == address(0) || feeRecipient_ == address(0) || owner_ == address(0)) {
            revert ZeroAddress();
        }
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh(feeBps_);
        collection = IERC1155(collection_);
        feeRecipient = feeRecipient_;
        feeBps = feeBps_;
        emit FeeUpdated(feeBps_, feeRecipient_);
    }

    // -----------------------------------------------------------------------
    // Selling
    // -----------------------------------------------------------------------

    /**
     * @notice Escrows `amount` copies of `cardId` and opens a listing.
     * @param expiresAt Unix timestamp, or 0 for no expiry.
     * @return listingId The new listing's id.
     */
    function list(
        uint256 cardId,
        uint256 amount,
        uint256 unitPrice,
        uint64 expiresAt
    ) external nonReentrant whenNotPaused returns (uint256 listingId) {
        if (amount == 0) revert ZeroAmount();
        if (unitPrice == 0) revert ZeroPrice();
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert ExpiryInPast(expiresAt);

        listingId = nextListingId++;
        _listings[listingId] = Listing({
            seller: msg.sender,
            cardId: cardId,
            amount: amount,
            unitPrice: unitPrice,
            expiresAt: expiresAt,
            active: true
        });

        emit Listed(listingId, msg.sender, cardId, amount, unitPrice, expiresAt);

        // Escrow last: the transfer hands control to the collection contract,
        // so every piece of our own state is already consistent by then.
        collection.safeTransferFrom(msg.sender, address(this), cardId, amount, "");
    }

    /// @notice Cancels a listing and returns whatever is still escrowed.
    function cancel(uint256 listingId) external nonReentrant {
        Listing storage listing = _requireListing(listingId);
        if (listing.seller != msg.sender) revert NotSeller(msg.sender, listing.seller);
        if (!listing.active) revert ListingInactive(listingId);

        uint256 remaining = listing.amount;
        listing.active = false;
        listing.amount = 0;

        emit ListingCancelled(listingId, msg.sender, remaining);
        if (remaining > 0) {
            collection.safeTransferFrom(address(this), msg.sender, listing.cardId, remaining, "");
        }
    }

    // -----------------------------------------------------------------------
    // Buying
    // -----------------------------------------------------------------------

    /**
     * @notice Buys `amount` copies from a listing. Partial fills are allowed.
     *
     * @dev Payment must be exact. Accepting an overpayment and refunding the
     *      difference means sending ETH to the buyer mid-call, which is another
     *      reentrancy surface for no benefit — the exact price is knowable from
     *      the listing before the call.
     */
    function buy(uint256 listingId, uint256 amount) external payable nonReentrant whenNotPaused {
        Listing storage listing = _requireListing(listingId);
        if (!listing.active) revert ListingInactive(listingId);
        if (listing.expiresAt != 0 && block.timestamp > listing.expiresAt) {
            revert ListingExpired(listingId);
        }
        if (amount == 0) revert ZeroAmount();
        if (amount > listing.amount) revert InsufficientListingAmount(listing.amount, amount);
        if (msg.sender == listing.seller) revert CannotBuyOwnListing();

        uint256 totalPrice = listing.unitPrice * amount;
        if (msg.value != totalPrice) revert IncorrectPayment(totalPrice, msg.value);

        uint256 fee = (totalPrice * feeBps) / BPS_DENOMINATOR;
        uint256 sellerAmount = totalPrice - fee;

        address seller = listing.seller;
        uint256 cardId = listing.cardId;

        listing.amount -= amount;
        if (listing.amount == 0) listing.active = false;

        proceeds[seller] += sellerAmount;
        if (fee > 0) proceeds[feeRecipient] += fee;

        emit Purchased(listingId, msg.sender, seller, cardId, amount, totalPrice, fee);

        collection.safeTransferFrom(address(this), msg.sender, cardId, amount, "");
    }

    // -----------------------------------------------------------------------
    // Proceeds
    // -----------------------------------------------------------------------

    /// @notice Withdraws everything owed to the caller.
    function withdraw() external nonReentrant {
        _withdrawTo(msg.sender);
    }

    /**
     * @notice Pushes everything owed to `account` out to `account`.
     *
     * @dev Deliberately permissionless, because the money can only ever go to
     *      the address it is already owed to — the caller gains nothing but the
     *      gas bill. This exists because the fee recipient is the
     *      `RewardDistributor`, a contract with no reason to carry marketplace
     *      integration code of its own: without this, accrued fees would sit
     *      credited to an address that cannot call `withdraw()` and the prize
     *      pool could never be funded.
     */
    function withdrawFor(address account) external nonReentrant {
        if (account == address(0)) revert ZeroAddress();
        _withdrawTo(account);
    }

    // -----------------------------------------------------------------------
    // Views
    // -----------------------------------------------------------------------

    function getListing(uint256 listingId) external view returns (Listing memory) {
        return _listings[listingId];
    }

    /// @notice True when a listing can be bought right now.
    function isFillable(uint256 listingId) external view returns (bool) {
        Listing storage listing = _listings[listingId];
        if (listing.seller == address(0) || !listing.active || listing.amount == 0) return false;
        if (listing.expiresAt != 0 && block.timestamp > listing.expiresAt) return false;
        return true;
    }

    function totalPriceFor(uint256 listingId, uint256 amount) external view returns (uint256) {
        return _listings[listingId].unitPrice * amount;
    }

    // -----------------------------------------------------------------------
    // Admin
    // -----------------------------------------------------------------------

    /**
     * @notice Updates the marketplace fee and its recipient.
     * @dev Bounded by `MAX_FEE_BPS`. Escrowed listings keep their stored unit
     *      price, so a fee change only ever affects the split of future fills —
     *      never the price a buyer sees.
     */
    function setFee(uint96 newFeeBps, address newFeeRecipient) external onlyOwner {
        if (newFeeBps > MAX_FEE_BPS) revert FeeTooHigh(newFeeBps);
        if (newFeeRecipient == address(0)) revert ZeroAddress();
        feeBps = newFeeBps;
        feeRecipient = newFeeRecipient;
        emit FeeUpdated(newFeeBps, newFeeRecipient);
    }

    /**
     * @notice Halts listing and buying.
     * @dev `cancel` and `withdraw` deliberately keep working while paused:
     *      a pause is for stopping trade during an incident, not for trapping
     *      other people's cards and money inside the contract.
     */
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // -----------------------------------------------------------------------
    // Internals
    // -----------------------------------------------------------------------

    function _withdrawTo(address account) private {
        uint256 amount = proceeds[account];
        if (amount == 0) revert NothingToWithdraw();
        proceeds[account] = 0;
        emit ProceedsWithdrawn(account, amount);
        payable(account).sendValue(amount);
    }

    function _requireListing(uint256 listingId) private view returns (Listing storage listing) {
        listing = _listings[listingId];
        if (listing.seller == address(0)) revert ListingNotFound(listingId);
    }
}
