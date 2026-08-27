// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";

interface ICardMinter {
    function mintBatch(address to, uint256[] calldata cardIds, uint256[] calldata amounts) external;
}

/**
 * @title RewardDistributor
 * @notice Season-end payouts: card bundles and ETH prizes, claimed against a
 *         per-season Merkle root.
 *
 * @dev A season's final standings are computed off-chain — they depend on match
 *      history, which is not and should not be on-chain. Publishing one root
 *      per season turns that off-chain computation into something every player
 *      can verify: the root is public, the leaves are published alongside it,
 *      and anyone can check that their own row hashes into the root the
 *      contract is paying against.
 *
 *      ETH prizes are funded by marketplace fees. `CardMarketplace` credits its
 *      fee to this contract's address; the owner withdraws from the marketplace
 *      into here with `fundSeason`. Trading pays for competition, which is the
 *      economy's only real loop — see docs/ECONOMY.md.
 *
 *      Claims are one-shot per (season, account). A partially-claimable design
 *      would need per-leaf accounting for no benefit: a leaf is one player's
 *      entire prize.
 */
contract RewardDistributor is AccessControl, ReentrancyGuard, Pausable {
    using Address for address payable;

    bytes32 public constant SEASON_ADMIN_ROLE = keccak256("SEASON_ADMIN_ROLE");

    struct Season {
        bytes32 merkleRoot;
        /// @notice ETH set aside for this season, in wei.
        uint256 fundedWei;
        /// @notice ETH already claimed, in wei.
        uint256 claimedWei;
        /// @notice Claims are rejected after this timestamp. Zero means no deadline.
        uint64 claimDeadline;
        bool finalised;
    }

    /// @notice The collection this contract may mint from. Requires MINTER_ROLE there.
    ICardMinter public immutable collection;

    mapping(uint256 seasonId => Season) private _seasons;
    mapping(uint256 seasonId => mapping(address account => bool)) public claimed;

    /// @notice ETH held for seasons, so a stray transfer cannot be claimed as prize money.
    uint256 public totalReserved;

    event SeasonFinalised(uint256 indexed seasonId, bytes32 merkleRoot, uint64 claimDeadline);
    event SeasonFunded(uint256 indexed seasonId, uint256 amount);
    event RewardClaimed(
        uint256 indexed seasonId,
        address indexed account,
        uint256 ethAmount,
        uint256 cardCount
    );
    event UnclaimedSwept(uint256 indexed seasonId, address indexed to, uint256 amount);

    error ZeroAddress();
    error SeasonAlreadyFinalised(uint256 seasonId);
    error SeasonNotFinalised(uint256 seasonId);
    error AlreadyClaimed(uint256 seasonId, address account);
    error InvalidProof();
    error ClaimWindowClosed(uint256 seasonId);
    error ClaimWindowStillOpen(uint256 seasonId);
    error InsufficientSeasonFunds(uint256 seasonId, uint256 requested, uint256 available);
    error ArrayLengthMismatch();
    error EmptyReward();
    error NothingToSweep();
    error ZeroRoot();

    constructor(address collection_, address admin) {
        if (collection_ == address(0) || admin == address(0)) revert ZeroAddress();
        collection = ICardMinter(collection_);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(SEASON_ADMIN_ROLE, admin);
    }

    // -----------------------------------------------------------------------
    // Season lifecycle
    // -----------------------------------------------------------------------

    /**
     * @notice Publishes the final standings for a season.
     * @dev A root can only be set once. Allowing it to be rewritten would let an
     *      admin retroactively change who won after the fact, which defeats the
     *      entire point of publishing it.
     */
    function finaliseSeason(
        uint256 seasonId,
        bytes32 merkleRoot,
        uint64 claimDeadline
    ) external onlyRole(SEASON_ADMIN_ROLE) {
        Season storage season = _seasons[seasonId];
        if (season.finalised) revert SeasonAlreadyFinalised(seasonId);
        if (merkleRoot == bytes32(0)) revert ZeroRoot();
        season.merkleRoot = merkleRoot;
        season.claimDeadline = claimDeadline;
        season.finalised = true;
        emit SeasonFinalised(seasonId, merkleRoot, claimDeadline);
    }

    /// @notice Adds ETH to a season's prize pool. Callable before or after finalising.
    function fundSeason(uint256 seasonId) external payable {
        if (msg.value == 0) revert EmptyReward();
        _seasons[seasonId].fundedWei += msg.value;
        totalReserved += msg.value;
        emit SeasonFunded(seasonId, msg.value);
    }

    // -----------------------------------------------------------------------
    // Claiming
    // -----------------------------------------------------------------------

    /**
     * @notice Claims a season reward.
     *
     * @dev The leaf is double-hashed (`keccak256(bytes.concat(keccak256(...)))`)
     *      following OpenZeppelin's standard tree layout, which prevents a
     *      second-preimage attack where an internal node is passed off as a leaf.
     */
    function claim(
        uint256 seasonId,
        uint256 ethAmount,
        uint256[] calldata cardIds,
        uint256[] calldata amounts,
        bytes32[] calldata proof
    ) external nonReentrant whenNotPaused {
        Season storage season = _seasons[seasonId];
        if (!season.finalised) revert SeasonNotFinalised(seasonId);
        if (season.claimDeadline != 0 && block.timestamp > season.claimDeadline) {
            revert ClaimWindowClosed(seasonId);
        }
        if (claimed[seasonId][msg.sender]) revert AlreadyClaimed(seasonId, msg.sender);
        if (cardIds.length != amounts.length) revert ArrayLengthMismatch();
        if (ethAmount == 0 && cardIds.length == 0) revert EmptyReward();

        bytes32 leaf = keccak256(
            bytes.concat(keccak256(abi.encode(seasonId, msg.sender, ethAmount, cardIds, amounts)))
        );
        if (!MerkleProof.verifyCalldata(proof, season.merkleRoot, leaf)) revert InvalidProof();

        claimed[seasonId][msg.sender] = true;

        if (ethAmount > 0) {
            uint256 available = season.fundedWei - season.claimedWei;
            if (ethAmount > available) {
                revert InsufficientSeasonFunds(seasonId, ethAmount, available);
            }
            season.claimedWei += ethAmount;
            totalReserved -= ethAmount;
        }

        emit RewardClaimed(seasonId, msg.sender, ethAmount, cardIds.length);

        // Cards first: minting calls into the collection, which may call the
        // recipient's ERC-1155 hook. Every accounting write above is already
        // done, and `nonReentrant` closes the door regardless.
        if (cardIds.length > 0) {
            collection.mintBatch(msg.sender, cardIds, amounts);
        }
        if (ethAmount > 0) {
            payable(msg.sender).sendValue(ethAmount);
        }
    }

    /// @notice The exact leaf a claimer must be included under. Mirrors `claim`.
    function leafFor(
        uint256 seasonId,
        address account,
        uint256 ethAmount,
        uint256[] calldata cardIds,
        uint256[] calldata amounts
    ) external pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(seasonId, account, ethAmount, cardIds, amounts))));
    }

    // -----------------------------------------------------------------------
    // Views
    // -----------------------------------------------------------------------

    function getSeason(uint256 seasonId) external view returns (Season memory) {
        return _seasons[seasonId];
    }

    function unclaimedWei(uint256 seasonId) external view returns (uint256) {
        Season storage season = _seasons[seasonId];
        return season.fundedWei - season.claimedWei;
    }

    // -----------------------------------------------------------------------
    // Admin
    // -----------------------------------------------------------------------

    /**
     * @notice Recovers prize money nobody claimed, once the window has closed.
     * @dev Only possible for a season with a deadline that has passed, so funds
     *      can never be pulled out from under a claimant who still has time.
     */
    function sweepUnclaimed(
        uint256 seasonId,
        address payable to
    ) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        Season storage season = _seasons[seasonId];
        if (!season.finalised) revert SeasonNotFinalised(seasonId);
        if (season.claimDeadline == 0 || block.timestamp <= season.claimDeadline) {
            revert ClaimWindowStillOpen(seasonId);
        }
        uint256 amount = season.fundedWei - season.claimedWei;
        if (amount == 0) revert NothingToSweep();

        season.claimedWei = season.fundedWei;
        totalReserved -= amount;
        emit UnclaimedSwept(seasonId, to, amount);
        to.sendValue(amount);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /// @notice Accepts marketplace fee withdrawals. Unattributed ETH is not claimable.
    receive() external payable {}
}
