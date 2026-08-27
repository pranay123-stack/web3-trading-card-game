// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaseTest} from "./BaseTest.sol";
import {RewardDistributor} from "../src/RewardDistributor.sol";
import {Merkle} from "./helpers/Merkle.sol";
import {ReentrantClaimer} from "./mocks/Malicious.sol";

contract RewardDistributorTest is BaseTest {
    uint256 internal constant SEASON = 1;

    uint256[] internal noCards;
    uint256[] internal noAmounts;

    function _leaf(
        address account,
        uint256 ethAmount,
        uint256[] memory cardIds,
        uint256[] memory amounts
    ) internal pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(SEASON, account, ethAmount, cardIds, amounts))));
    }

    /// @dev A three-leaf season: ETH only, cards only, and both.
    function _buildSeason()
        internal
        returns (
            bytes32 root,
            bytes32[] memory leaves,
            uint256[] memory prizeCards,
            uint256[] memory prizeAmounts
        )
    {
        prizeCards = _ids(10, 18);
        prizeAmounts = new uint256[](2);
        prizeAmounts[0] = 1;
        prizeAmounts[1] = 1;

        leaves = new bytes32[](3);
        leaves[0] = _leaf(alice, 1 ether, noCards, noAmounts);
        leaves[1] = _leaf(bob, 0, prizeCards, prizeAmounts);
        leaves[2] = _leaf(carol, 0.5 ether, prizeCards, prizeAmounts);
        root = Merkle.root(leaves);

        vm.prank(admin);
        rewards.finaliseSeason(SEASON, root, uint64(block.timestamp + 30 days));
        rewards.fundSeason{value: 10 ether}(SEASON);
    }

    function setUp() public override {
        super.setUp();
        vm.deal(address(this), 100 ether);
    }

    // ---- season lifecycle -------------------------------------------------

    function test_finaliseSeason_requiresRole() public {
        vm.prank(alice);
        vm.expectRevert();
        rewards.finaliseSeason(SEASON, keccak256("root"), 0);
    }

    function test_finaliseSeason_rejectsZeroRoot() public {
        vm.prank(admin);
        vm.expectRevert(RewardDistributor.ZeroRoot.selector);
        rewards.finaliseSeason(SEASON, bytes32(0), 0);
    }

    /// @dev A rewritable root would let an admin change who won after the fact.
    function test_finaliseSeason_cannotBeRewritten() public {
        vm.startPrank(admin);
        rewards.finaliseSeason(SEASON, keccak256("root"), 0);
        vm.expectRevert(abi.encodeWithSelector(RewardDistributor.SeasonAlreadyFinalised.selector, SEASON));
        rewards.finaliseSeason(SEASON, keccak256("other"), 0);
        vm.stopPrank();
    }

    function test_fundSeason_tracksReservedBalance() public {
        rewards.fundSeason{value: 3 ether}(SEASON);
        assertEq(rewards.getSeason(SEASON).fundedWei, 3 ether);
        assertEq(rewards.totalReserved(), 3 ether);
        assertEq(address(rewards).balance, 3 ether);
    }

    function test_fundSeason_rejectsZero() public {
        vm.expectRevert(RewardDistributor.EmptyReward.selector);
        rewards.fundSeason{value: 0}(SEASON);
    }

    // ---- claiming ---------------------------------------------------------

    function test_claim_paysEth() public {
        (, bytes32[] memory leaves, , ) = _buildSeason();
        bytes32[] memory proof = Merkle.proof(leaves, 0);

        uint256 before = alice.balance;
        vm.prank(alice);
        rewards.claim(SEASON, 1 ether, noCards, noAmounts, proof);

        assertEq(alice.balance, before + 1 ether);
        assertTrue(rewards.claimed(SEASON, alice));
        assertEq(rewards.unclaimedWei(SEASON), 9 ether);
    }

    function test_claim_mintsCards() public {
        (
            ,
            bytes32[] memory leaves,
            uint256[] memory prizeCards,
            uint256[] memory prizeAmounts
        ) = _buildSeason();
        bytes32[] memory proof = Merkle.proof(leaves, 1);

        vm.prank(bob);
        rewards.claim(SEASON, 0, prizeCards, prizeAmounts, proof);

        assertEq(cards.balanceOf(bob, 10), 1);
        assertEq(cards.balanceOf(bob, 18), 1);
    }

    function test_claim_paysBothInOneCall() public {
        (
            ,
            bytes32[] memory leaves,
            uint256[] memory prizeCards,
            uint256[] memory prizeAmounts
        ) = _buildSeason();
        bytes32[] memory proof = Merkle.proof(leaves, 2);

        uint256 before = carol.balance;
        vm.prank(carol);
        rewards.claim(SEASON, 0.5 ether, prizeCards, prizeAmounts, proof);

        assertEq(carol.balance, before + 0.5 ether);
        assertEq(cards.balanceOf(carol, 10), 1);
    }

    function test_claim_rejectsDoubleClaim() public {
        (, bytes32[] memory leaves, , ) = _buildSeason();
        bytes32[] memory proof = Merkle.proof(leaves, 0);

        vm.startPrank(alice);
        rewards.claim(SEASON, 1 ether, noCards, noAmounts, proof);
        vm.expectRevert(abi.encodeWithSelector(RewardDistributor.AlreadyClaimed.selector, SEASON, alice));
        rewards.claim(SEASON, 1 ether, noCards, noAmounts, proof);
        vm.stopPrank();
    }

    /// @dev Someone else's proof must not work for your address.
    function test_claim_rejectsStolenProof() public {
        (, bytes32[] memory leaves, , ) = _buildSeason();
        bytes32[] memory proof = Merkle.proof(leaves, 0); // Alice's

        vm.prank(bob);
        vm.expectRevert(RewardDistributor.InvalidProof.selector);
        rewards.claim(SEASON, 1 ether, noCards, noAmounts, proof);
    }

    /// @dev Nor may you inflate your own amount and reuse a valid proof.
    function test_claim_rejectsInflatedAmount() public {
        (, bytes32[] memory leaves, , ) = _buildSeason();
        bytes32[] memory proof = Merkle.proof(leaves, 0);

        vm.prank(alice);
        vm.expectRevert(RewardDistributor.InvalidProof.selector);
        rewards.claim(SEASON, 9 ether, noCards, noAmounts, proof);
    }

    function test_claim_rejectsUnfinalisedSeason() public {
        bytes32[] memory proof = new bytes32[](0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RewardDistributor.SeasonNotFinalised.selector, uint256(7)));
        rewards.claim(7, 1 ether, noCards, noAmounts, proof);
    }

    function test_claim_rejectsAfterDeadline() public {
        (, bytes32[] memory leaves, , ) = _buildSeason();
        bytes32[] memory proof = Merkle.proof(leaves, 0);

        vm.warp(block.timestamp + 31 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RewardDistributor.ClaimWindowClosed.selector, SEASON));
        rewards.claim(SEASON, 1 ether, noCards, noAmounts, proof);
    }

    function test_claim_rejectsWhenSeasonIsUnderfunded() public {
        bytes32[] memory leaves = new bytes32[](2);
        leaves[0] = _leaf(alice, 5 ether, noCards, noAmounts);
        leaves[1] = _leaf(bob, 5 ether, noCards, noAmounts);
        bytes32 root = Merkle.root(leaves);

        vm.prank(admin);
        rewards.finaliseSeason(SEASON, root, 0);
        rewards.fundSeason{value: 6 ether}(SEASON);

        vm.prank(alice);
        rewards.claim(SEASON, 5 ether, noCards, noAmounts, Merkle.proof(leaves, 0));

        vm.prank(bob);
        vm.expectRevert(
            abi.encodeWithSelector(
                RewardDistributor.InsufficientSeasonFunds.selector,
                SEASON,
                5 ether,
                1 ether
            )
        );
        rewards.claim(SEASON, 5 ether, noCards, noAmounts, Merkle.proof(leaves, 1));
    }

    function test_claim_rejectsEmptyReward() public {
        (, bytes32[] memory leaves, , ) = _buildSeason();
        vm.prank(alice);
        vm.expectRevert(RewardDistributor.EmptyReward.selector);
        rewards.claim(SEASON, 0, noCards, noAmounts, Merkle.proof(leaves, 0));
    }

    function test_claim_rejectsMismatchedArrays() public {
        (, bytes32[] memory leaves, , ) = _buildSeason();
        uint256[] memory ids = _ids(1, 2);
        uint256[] memory amounts = _ids(1);
        vm.prank(alice);
        vm.expectRevert(RewardDistributor.ArrayLengthMismatch.selector);
        rewards.claim(SEASON, 1 ether, ids, amounts, Merkle.proof(leaves, 0));
    }

    /**
     * @dev Second-preimage resistance: passing an *internal node* as if it were
     *      a leaf must not verify. The double-hashed leaf encoding is what
     *      prevents it, and this test is the reason the encoding is not simply
     *      `keccak256(abi.encodePacked(...))`.
     */
    function test_claim_rejectsInternalNodePassedAsLeaf() public {
        bytes32[] memory leaves = new bytes32[](4);
        leaves[0] = _leaf(alice, 1 ether, noCards, noAmounts);
        leaves[1] = _leaf(bob, 1 ether, noCards, noAmounts);
        leaves[2] = _leaf(carol, 1 ether, noCards, noAmounts);
        leaves[3] = _leaf(admin, 1 ether, noCards, noAmounts);
        bytes32 root = Merkle.root(leaves);

        vm.prank(admin);
        rewards.finaliseSeason(SEASON, root, 0);
        rewards.fundSeason{value: 10 ether}(SEASON);

        // The attacker knows the internal node but cannot present a preimage
        // for it that matches the (season, account, amounts) encoding.
        bytes32[] memory bogusProof = new bytes32[](1);
        bogusProof[0] = Merkle.hashPair(leaves[2], leaves[3]);

        address attacker = makeAddr("preimage-attacker");
        vm.prank(attacker);
        vm.expectRevert(RewardDistributor.InvalidProof.selector);
        rewards.claim(SEASON, 1 ether, noCards, noAmounts, bogusProof);
    }

    function test_reentrancy_claimIsBlocked() public {
        ReentrantClaimer attacker = new ReentrantClaimer(address(rewards));

        bytes32[] memory leaves = new bytes32[](2);
        leaves[0] = _leaf(address(attacker), 1 ether, noCards, noAmounts);
        leaves[1] = _leaf(bob, 1 ether, noCards, noAmounts);
        bytes32 root = Merkle.root(leaves);

        vm.prank(admin);
        rewards.finaliseSeason(SEASON, root, 0);
        rewards.fundSeason{value: 10 ether}(SEASON);

        attacker.attack(SEASON, 1 ether, Merkle.proof(leaves, 0));

        assertFalse(attacker.reentered(), "reentrancy succeeded");
        assertEq(address(attacker).balance, 1 ether, "should have received exactly one prize");
        assertEq(rewards.unclaimedWei(SEASON), 9 ether);
    }

    // ---- sweeping ---------------------------------------------------------

    function test_sweepUnclaimed_onlyAfterTheWindowCloses() public {
        (, bytes32[] memory leaves, , ) = _buildSeason();
        vm.prank(alice);
        rewards.claim(SEASON, 1 ether, noCards, noAmounts, Merkle.proof(leaves, 0));

        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(RewardDistributor.ClaimWindowStillOpen.selector, SEASON));
        rewards.sweepUnclaimed(SEASON, payable(treasury));

        vm.warp(block.timestamp + 31 days);
        vm.prank(admin);
        rewards.sweepUnclaimed(SEASON, payable(treasury));
        assertEq(treasury.balance, 9 ether);
        assertEq(rewards.unclaimedWei(SEASON), 0);
    }

    function test_sweepUnclaimed_requiresAdmin() public {
        _buildSeason();
        vm.warp(block.timestamp + 31 days);
        vm.prank(alice);
        vm.expectRevert();
        rewards.sweepUnclaimed(SEASON, payable(alice));
    }

    function test_sweepUnclaimed_refusesSeasonsWithNoDeadline() public {
        vm.prank(admin);
        rewards.finaliseSeason(SEASON, keccak256("root"), 0);
        rewards.fundSeason{value: 1 ether}(SEASON);

        vm.warp(block.timestamp + 3650 days);
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(RewardDistributor.ClaimWindowStillOpen.selector, SEASON));
        rewards.sweepUnclaimed(SEASON, payable(treasury));
    }

    function test_pause_blocksClaims() public {
        (, bytes32[] memory leaves, , ) = _buildSeason();
        vm.prank(admin);
        rewards.pause();

        vm.prank(alice);
        vm.expectRevert();
        rewards.claim(SEASON, 1 ether, noCards, noAmounts, Merkle.proof(leaves, 0));
    }

    // ---- fuzz -------------------------------------------------------------

    function testFuzz_seasonAccountingNeverGoesNegative(uint96 funded, uint96 prize) public {
        uint256 fundedWei = bound(funded, 1, 100 ether);
        uint256 prizeWei = bound(prize, 1, 100 ether);

        bytes32[] memory leaves = new bytes32[](2);
        leaves[0] = _leaf(alice, prizeWei, noCards, noAmounts);
        leaves[1] = _leaf(bob, 1, noCards, noAmounts);
        bytes32 root = Merkle.root(leaves);

        vm.prank(admin);
        rewards.finaliseSeason(SEASON, root, 0);
        rewards.fundSeason{value: fundedWei}(SEASON);

        vm.prank(alice);
        if (prizeWei > fundedWei) {
            vm.expectRevert();
            rewards.claim(SEASON, prizeWei, noCards, noAmounts, Merkle.proof(leaves, 0));
        } else {
            rewards.claim(SEASON, prizeWei, noCards, noAmounts, Merkle.proof(leaves, 0));
            assertEq(rewards.getSeason(SEASON).claimedWei, prizeWei);
        }
        assertLe(rewards.getSeason(SEASON).claimedWei, rewards.getSeason(SEASON).fundedWei);
        assertGe(address(rewards).balance, rewards.unclaimedWei(SEASON));
    }
}
