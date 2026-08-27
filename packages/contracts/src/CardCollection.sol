// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {ERC1155Supply} from "@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Supply.sol";
import {ERC1155Pausable} from "@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Pausable.sol";
import {ERC1155Burnable} from "@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Burnable.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/**
 * @title CardCollection
 * @notice The on-chain card collection for AetherForge. One ERC-1155 `id` per
 *         card *design*; a balance is how many copies of that design a wallet
 *         owns.
 *
 * @dev Why ERC-1155 and not ERC-721:
 *
 *      A trading card is semi-fungible. There is one "Ember Drake" design and
 *      many interchangeable copies of it. Modelling that with ERC-721 would
 *      mean a distinct tokenId per physical copy — millions of ids, a metadata
 *      lookup per copy, one `transferFrom` per card in a 30-card trade, and no
 *      cheap way to answer "how many Ember Drakes does this wallet hold?",
 *      which is the exact question deck validation asks on every match.
 *
 *      With ERC-1155 that question is `balanceOf(player, cardId)`, a whole deck
 *      is one `balanceOfBatch`, and a trade is one `safeBatchTransferFrom`.
 *      Rarity scarcity is enforced on-chain by a per-id supply cap.
 *
 *      The accepted trade-off is that individual copies are indistinguishable,
 *      so per-copy provenance is impossible. For a card game that is correct:
 *      copies of a design are a commodity.
 *
 *      Minting is never permissionless. It happens either through `MINTER_ROLE`
 *      (used by the reward distributor) or by redeeming an EIP-712 voucher
 *      signed by `SIGNER_ROLE`. The voucher path is how a player claims their
 *      starter pack: the backend signs, the player pays their own gas, and the
 *      backend never needs a funded hot wallet or the ability to move anyone's
 *      assets.
 */
contract CardCollection is
    ERC1155,
    ERC1155Supply,
    ERC1155Pausable,
    ERC1155Burnable,
    ERC2981,
    AccessControl,
    EIP712
{
    // -----------------------------------------------------------------------
    // Roles
    // -----------------------------------------------------------------------

    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    bytes32 public constant SIGNER_ROLE = keccak256("SIGNER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant URI_SETTER_ROLE = keccak256("URI_SETTER_ROLE");
    bytes32 public constant SUPPLY_ADMIN_ROLE = keccak256("SUPPLY_ADMIN_ROLE");

    /// @dev keccak256("MintVoucher(address recipient,uint256[] cardIds,uint256[] amounts,uint256 nonce,uint256 deadline)")
    bytes32 private constant MINT_VOUCHER_TYPEHASH = keccak256(
        "MintVoucher(address recipient,uint256[] cardIds,uint256[] amounts,uint256 nonce,uint256 deadline)"
    );

    /// @notice Royalty ceiling, in basis points. Hard-coded so no admin can set 100%.
    uint96 public constant MAX_ROYALTY_BPS = 1000; // 10%

    // -----------------------------------------------------------------------
    // Storage
    // -----------------------------------------------------------------------

    string public name;
    string public symbol;

    /// @notice Base URI. Token metadata lives at `{baseURI}{id}.json`.
    string private _baseTokenURI;

    /// @notice Hard cap on lifetime supply per card id. Zero means "not mintable".
    mapping(uint256 cardId => uint256 cap) public maxSupply;

    /// @notice Consumed voucher nonces, per recipient.
    mapping(address recipient => mapping(uint256 nonce => bool used)) public voucherUsed;

    /// @notice Highest card id the set defines. Ids above it can never be minted.
    uint256 public maxCardId;

    // -----------------------------------------------------------------------
    // Events
    // -----------------------------------------------------------------------

    event BaseURIUpdated(string baseURI);
    event MaxSupplySet(uint256 indexed cardId, uint256 cap);
    event MaxCardIdSet(uint256 maxCardId);
    event VoucherRedeemed(address indexed recipient, uint256 indexed nonce, uint256 cardCount);
    event RoyaltyUpdated(address receiver, uint96 feeBps);

    // -----------------------------------------------------------------------
    // Errors
    // -----------------------------------------------------------------------

    error ArrayLengthMismatch();
    error EmptyArray();
    error UnknownCard(uint256 cardId);
    error SupplyCapExceeded(uint256 cardId, uint256 requested, uint256 remaining);
    error SupplyCapNotSet(uint256 cardId);
    error CapBelowMinted(uint256 cardId, uint256 cap, uint256 minted);
    error VoucherExpired(uint256 deadline);
    error VoucherAlreadyUsed(uint256 nonce);
    error InvalidSigner(address recovered);
    error ZeroAmount();
    error ZeroAddress();
    error RoyaltyTooHigh(uint96 feeBps);

    // -----------------------------------------------------------------------
    // Construction
    // -----------------------------------------------------------------------

    /**
     * @param admin        Receives `DEFAULT_ADMIN_ROLE` and every operational role.
     * @param baseURI_     Metadata base, e.g. `ipfs://<cid>/`.
     * @param royaltyReceiver Address paid ERC-2981 royalties on secondary sales.
     * @param royaltyBps   Royalty in basis points, capped by `MAX_ROYALTY_BPS`.
     */
    constructor(
        address admin,
        string memory baseURI_,
        address royaltyReceiver,
        uint96 royaltyBps
    ) ERC1155(baseURI_) EIP712("AetherForgeCards", "1") {
        if (admin == address(0) || royaltyReceiver == address(0)) revert ZeroAddress();
        if (royaltyBps > MAX_ROYALTY_BPS) revert RoyaltyTooHigh(royaltyBps);

        name = "AetherForge Cards";
        symbol = "AFC";
        _baseTokenURI = baseURI_;

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        _grantRole(URI_SETTER_ROLE, admin);
        _grantRole(SUPPLY_ADMIN_ROLE, admin);

        _setDefaultRoyalty(royaltyReceiver, royaltyBps);
        emit RoyaltyUpdated(royaltyReceiver, royaltyBps);
    }

    // -----------------------------------------------------------------------
    // Metadata
    // -----------------------------------------------------------------------

    /**
     * @notice Per-id metadata URI.
     * @dev ERC-1155's `{id}` substitution convention is deliberately not used.
     *      Every consumer would have to know to hex-pad the id, and half of
     *      them get it wrong. A plain `{base}{id}.json` is unambiguous.
     */
    function uri(uint256 cardId) public view override returns (string memory) {
        if (cardId == 0 || cardId > maxCardId) revert UnknownCard(cardId);
        return string.concat(_baseTokenURI, Strings.toString(cardId), ".json");
    }

    function baseURI() external view returns (string memory) {
        return _baseTokenURI;
    }

    function setBaseURI(string calldata newBaseURI) external onlyRole(URI_SETTER_ROLE) {
        _baseTokenURI = newBaseURI;
        emit BaseURIUpdated(newBaseURI);
    }

    // -----------------------------------------------------------------------
    // Supply configuration
    // -----------------------------------------------------------------------

    /**
     * @notice Sets the lifetime cap for a card id.
     * @dev A cap may be lowered but never below what has already been minted,
     *      so a configuration mistake can never make existing balances exceed
     *      the cap and break the supply invariant.
     */
    function setMaxSupply(uint256 cardId, uint256 cap) public onlyRole(SUPPLY_ADMIN_ROLE) {
        if (cardId == 0 || cardId > maxCardId) revert UnknownCard(cardId);
        uint256 minted = totalSupply(cardId);
        if (cap < minted) revert CapBelowMinted(cardId, cap, minted);
        maxSupply[cardId] = cap;
        emit MaxSupplySet(cardId, cap);
    }

    function setMaxSupplyBatch(
        uint256[] calldata cardIds,
        uint256[] calldata caps
    ) external onlyRole(SUPPLY_ADMIN_ROLE) {
        if (cardIds.length != caps.length) revert ArrayLengthMismatch();
        if (cardIds.length == 0) revert EmptyArray();
        for (uint256 i = 0; i < cardIds.length; ++i) {
            setMaxSupply(cardIds[i], caps[i]);
        }
    }

    /**
     * @notice Raises the highest legal card id, e.g. when a new set ships.
     * @dev Only ever increases. Lowering it would orphan already-minted cards,
     *      making their metadata unreadable.
     */
    function setMaxCardId(uint256 newMaxCardId) external onlyRole(SUPPLY_ADMIN_ROLE) {
        if (newMaxCardId <= maxCardId) revert UnknownCard(newMaxCardId);
        maxCardId = newMaxCardId;
        emit MaxCardIdSet(newMaxCardId);
    }

    function remainingSupply(uint256 cardId) external view returns (uint256) {
        uint256 cap = maxSupply[cardId];
        uint256 minted = totalSupply(cardId);
        return cap > minted ? cap - minted : 0;
    }

    // -----------------------------------------------------------------------
    // Minting
    // -----------------------------------------------------------------------

    /// @notice Privileged mint, used by the reward distributor and by set setup.
    function mint(address to, uint256 cardId, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mintChecked(to, cardId, amount);
    }

    function mintBatch(
        address to,
        uint256[] calldata cardIds,
        uint256[] calldata amounts
    ) external onlyRole(MINTER_ROLE) {
        _mintBatchChecked(to, cardIds, amounts);
    }

    /**
     * @notice Redeems a signed voucher, minting its cards to the named recipient.
     *
     * @dev This is the starter-pack path. The signature is over an EIP-712
     *      struct that binds the recipient, the exact cards, a per-recipient
     *      nonce and an expiry — so a captured voucher cannot be replayed, cannot
     *      be redirected to another wallet, and stops working on its own.
     *
     *      Anyone may submit the transaction, but the cards can only ever land
     *      at `recipient`, so a relayer or a front-runner gains nothing.
     */
    function redeemVoucher(
        address recipient,
        uint256[] calldata cardIds,
        uint256[] calldata amounts,
        uint256 nonce,
        uint256 deadline,
        bytes calldata signature
    ) external {
        if (block.timestamp > deadline) revert VoucherExpired(deadline);
        if (voucherUsed[recipient][nonce]) revert VoucherAlreadyUsed(nonce);
        if (cardIds.length != amounts.length) revert ArrayLengthMismatch();
        if (cardIds.length == 0) revert EmptyArray();

        bytes32 structHash = keccak256(
            abi.encode(
                MINT_VOUCHER_TYPEHASH,
                recipient,
                keccak256(abi.encodePacked(cardIds)),
                keccak256(abi.encodePacked(amounts)),
                nonce,
                deadline
            )
        );
        address signer = ECDSA.recover(_hashTypedDataV4(structHash), signature);
        if (!hasRole(SIGNER_ROLE, signer)) revert InvalidSigner(signer);

        // Consume the nonce before minting: reentrancy through the ERC-1155
        // receiver hook must not find an unused nonce.
        voucherUsed[recipient][nonce] = true;

        _mintBatchChecked(recipient, cardIds, amounts);
        emit VoucherRedeemed(recipient, nonce, cardIds.length);
    }

    /// @notice EIP-712 domain separator, exposed so off-chain signers can verify their setup.
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    /// @notice The digest a voucher signer must sign. Mirrors `redeemVoucher` exactly.
    function hashVoucher(
        address recipient,
        uint256[] calldata cardIds,
        uint256[] calldata amounts,
        uint256 nonce,
        uint256 deadline
    ) external view returns (bytes32) {
        return
            _hashTypedDataV4(
                keccak256(
                    abi.encode(
                        MINT_VOUCHER_TYPEHASH,
                        recipient,
                        keccak256(abi.encodePacked(cardIds)),
                        keccak256(abi.encodePacked(amounts)),
                        nonce,
                        deadline
                    )
                )
            );
    }

    // -----------------------------------------------------------------------
    // Admin
    // -----------------------------------------------------------------------

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    function setDefaultRoyalty(address receiver, uint96 feeBps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (receiver == address(0)) revert ZeroAddress();
        if (feeBps > MAX_ROYALTY_BPS) revert RoyaltyTooHigh(feeBps);
        _setDefaultRoyalty(receiver, feeBps);
        emit RoyaltyUpdated(receiver, feeBps);
    }

    // -----------------------------------------------------------------------
    // Internals
    // -----------------------------------------------------------------------

    function _mintChecked(address to, uint256 cardId, uint256 amount) private {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        _assertMintable(cardId, amount);
        _mint(to, cardId, amount, "");
    }

    function _mintBatchChecked(address to, uint256[] calldata cardIds, uint256[] calldata amounts) private {
        if (to == address(0)) revert ZeroAddress();
        if (cardIds.length != amounts.length) revert ArrayLengthMismatch();
        if (cardIds.length == 0) revert EmptyArray();

        // Aggregate duplicates before checking, or a batch listing the same id
        // twice could slip past the cap one entry at a time.
        for (uint256 i = 0; i < cardIds.length; ++i) {
            if (amounts[i] == 0) revert ZeroAmount();
            uint256 requested = amounts[i];
            for (uint256 j = i + 1; j < cardIds.length; ++j) {
                if (cardIds[j] == cardIds[i]) requested += amounts[j];
            }
            _assertMintable(cardIds[i], requested);
        }
        _mintBatch(to, cardIds, amounts, "");
    }

    function _assertMintable(uint256 cardId, uint256 amount) private view {
        if (cardId == 0 || cardId > maxCardId) revert UnknownCard(cardId);
        uint256 cap = maxSupply[cardId];
        if (cap == 0) revert SupplyCapNotSet(cardId);
        uint256 minted = totalSupply(cardId);
        uint256 remaining = cap > minted ? cap - minted : 0;
        if (amount > remaining) revert SupplyCapExceeded(cardId, amount, remaining);
    }

    // -----------------------------------------------------------------------
    // Overrides
    // -----------------------------------------------------------------------

    function _update(
        address from,
        address to,
        uint256[] memory ids,
        uint256[] memory values
    ) internal override(ERC1155, ERC1155Supply, ERC1155Pausable) {
        super._update(from, to, ids, values);
    }

    function supportsInterface(
        bytes4 interfaceId
    ) public view override(ERC1155, ERC2981, AccessControl) returns (bool) {
        return super.supportsInterface(interfaceId);
    }
}
