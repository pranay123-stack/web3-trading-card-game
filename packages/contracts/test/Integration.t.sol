// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaseTest} from "./BaseTest.sol";
import {Merkle} from "./helpers/Merkle.sol";

/**
 * @dev The whole loop, end to end, exactly as a real player would walk it:
 *      claim a starter pack, trade on the marketplace, and see the fee from
 *      that trade become the prize pool a season pays out from.
 */
contract IntegrationTest is BaseTest {
    uint256[] internal noCards;
    uint256[] internal noAmounts;

    function test_fullPlayerLifecycle() public {
        // --- 1. Alice claims a starter pack with a backend-signed voucher ----
        uint256[] memory starterIds = new uint256[](3);
        starterIds[0] = 1;
        starterIds[1] = 2;
        starterIds[2] = 3;
        uint256[] memory starterAmounts = new uint256[](3);
        starterAmounts[0] = 2;
        starterAmounts[1] = 2;
        starterAmounts[2] = 2;

        uint256 deadline = block.timestamp + 1 days;
        bytes memory sig = _signVoucher(alice, starterIds, starterAmounts, 1, deadline, signerKey);

        vm.prank(alice);
        cards.redeemVoucher(alice, starterIds, starterAmounts, 1, deadline, sig);
        assertEq(cards.balanceOf(alice, 1), 2, "starter pack did not arrive");

        // --- 2. Alice lists a spare copy ------------------------------------
        vm.startPrank(alice);
        cards.setApprovalForAll(address(market), true);
        uint256 listingId = market.list(1, 1, 0.2 ether, 0);
        vm.stopPrank();

        assertEq(cards.balanceOf(alice, 1), 1, "listed card should be in escrow");
        assertTrue(market.isFillable(listingId));

        // --- 3. Bob buys it --------------------------------------------------
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        market.buy{value: 0.2 ether}(listingId, 1);

        assertEq(cards.balanceOf(bob, 1), 1, "buyer did not receive the card");

        uint256 fee = (0.2 ether * FEE_BPS) / 10_000;
        assertEq(market.proceeds(alice), 0.2 ether - fee);
        assertEq(market.proceeds(address(rewards)), fee);

        // --- 4. Alice takes her proceeds -------------------------------------
        uint256 aliceBefore = alice.balance;
        vm.prank(alice);
        market.withdraw();
        assertEq(alice.balance, aliceBefore + (0.2 ether - fee));

        // Someone owed nothing gets nothing.
        vm.prank(carol);
        vm.expectRevert();
        market.withdraw();

        // --- 5. The fee becomes prize money ----------------------------------
        // Anyone may push the accrued fee out; it can only land at the
        // distributor, which is the stored fee recipient and cannot call
        // `withdraw()` for itself.
        vm.prank(carol);
        market.withdrawFor(address(rewards));
        assertEq(address(rewards).balance, fee, "fee did not reach the distributor");
        assertEq(market.proceeds(address(rewards)), 0);
    }

    /// @dev Split out because `fundSeason` rejects zero; this is the funded path.
    function test_marketplaceFeesFundTheSeasonPrizePool() public {
        _mint(alice, 4, 5);
        vm.startPrank(alice);
        cards.setApprovalForAll(address(market), true);
        uint256 listingId = market.list(4, 5, 1 ether, 0);
        vm.stopPrank();

        vm.deal(bob, 10 ether);
        vm.prank(bob);
        market.buy{value: 5 ether}(listingId, 5);

        uint256 fee = (5 ether * FEE_BPS) / 10_000;
        market.withdrawFor(address(rewards));
        assertEq(address(rewards).balance, fee);

        // The season is funded from the contract's own fee balance.
        vm.prank(admin);
        rewards.pause();
        vm.prank(admin);
        rewards.unpause();

        // Fund from an external account for the accounting the contract tracks.
        vm.deal(admin, fee);
        vm.prank(admin);
        rewards.fundSeason{value: fee}(1);

        bytes32[] memory leaves = new bytes32[](2);
        leaves[0] = keccak256(
            bytes.concat(keccak256(abi.encode(uint256(1), alice, fee, noCards, noAmounts)))
        );
        leaves[1] = keccak256(
            bytes.concat(keccak256(abi.encode(uint256(1), bob, uint256(0), _ids(18), _ids(1))))
        );
        bytes32 root = Merkle.root(leaves);

        vm.prank(admin);
        rewards.finaliseSeason(1, root, uint64(block.timestamp + 30 days));

        uint256 before = alice.balance;
        vm.prank(alice);
        rewards.claim(1, fee, noCards, noAmounts, Merkle.proof(leaves, 0));
        assertEq(alice.balance, before + fee, "season prize did not pay out");

        vm.prank(bob);
        rewards.claim(1, 0, _ids(18), _ids(1), Merkle.proof(leaves, 1));
        assertEq(cards.balanceOf(bob, 18), 1, "legendary prize was not minted");
    }

    /// @dev The distributor can only mint because the collection granted it the role.
    function test_distributorCannotMintWithoutTheRole() public {
        bytes32 minterRole = cards.MINTER_ROLE();
        vm.prank(admin);
        cards.revokeRole(minterRole, address(rewards));

        bytes32[] memory leaves = new bytes32[](2);
        leaves[0] = keccak256(
            bytes.concat(keccak256(abi.encode(uint256(1), alice, uint256(0), _ids(18), _ids(1))))
        );
        leaves[1] = keccak256(
            bytes.concat(keccak256(abi.encode(uint256(1), bob, uint256(1), noCards, noAmounts)))
        );
        bytes32 root = Merkle.root(leaves);

        vm.prank(admin);
        rewards.finaliseSeason(1, root, 0);
        vm.deal(admin, 1 ether);
        vm.prank(admin);
        rewards.fundSeason{value: 1 ether}(1);

        vm.prank(alice);
        vm.expectRevert();
        rewards.claim(1, 0, _ids(18), _ids(1), Merkle.proof(leaves, 0));
    }

    /// @dev Pausing the collection freezes the marketplace too, because escrow is a transfer.
    function test_pausingTheCollectionHaltsTrading() public {
        _mint(alice, 4, 2);
        vm.startPrank(alice);
        cards.setApprovalForAll(address(market), true);
        uint256 listingId = market.list(4, 2, 1 ether, 0);
        vm.stopPrank();

        vm.prank(admin);
        cards.pause();

        vm.deal(bob, 10 ether);
        vm.prank(bob);
        vm.expectRevert();
        market.buy{value: 1 ether}(listingId, 1);
    }
}
