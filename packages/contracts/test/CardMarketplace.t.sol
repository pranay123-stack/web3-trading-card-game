// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {BaseTest} from "./BaseTest.sol";
import {CardMarketplace} from "../src/CardMarketplace.sol";
import {ReentrantBuyer, RejectingSeller} from "./mocks/Malicious.sol";

contract CardMarketplaceTest is BaseTest {
    uint256 internal constant CARD = 5;
    uint256 internal constant PRICE = 0.1 ether;

    function setUp() public override {
        super.setUp();
        _mint(alice, CARD, 10);
        vm.prank(alice);
        cards.setApprovalForAll(address(market), true);
        vm.deal(bob, 100 ether);
        vm.deal(carol, 100 ether);
    }

    function _list(uint256 amount, uint256 unitPrice) internal returns (uint256) {
        vm.prank(alice);
        return market.list(CARD, amount, unitPrice, 0);
    }

    // ---- listing ----------------------------------------------------------

    function test_list_escrowsTheCards() public {
        uint256 id = _list(3, PRICE);
        assertEq(cards.balanceOf(alice, CARD), 7);
        assertEq(cards.balanceOf(address(market), CARD), 3);

        CardMarketplace.Listing memory listing = market.getListing(id);
        assertEq(listing.seller, alice);
        assertEq(listing.amount, 3);
        assertEq(listing.unitPrice, PRICE);
        assertTrue(listing.active);
    }

    function test_list_rejectsZeroAmountOrPrice() public {
        vm.startPrank(alice);
        vm.expectRevert(CardMarketplace.ZeroAmount.selector);
        market.list(CARD, 0, PRICE, 0);
        vm.expectRevert(CardMarketplace.ZeroPrice.selector);
        market.list(CARD, 1, 0, 0);
        vm.stopPrank();
    }

    function test_list_rejectsPastExpiry() public {
        vm.warp(1000);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CardMarketplace.ExpiryInPast.selector, uint64(999)));
        market.list(CARD, 1, PRICE, 999);
    }

    /// @dev Escrow's whole point: you cannot list what you no longer hold.
    function test_list_failsWithoutTheCards() public {
        vm.prank(alice);
        cards.safeTransferFrom(alice, carol, CARD, 10, "");
        vm.prank(alice);
        vm.expectRevert();
        market.list(CARD, 1, PRICE, 0);
    }

    // ---- buying -----------------------------------------------------------

    function test_buy_transfersCardsAndSplitsPayment() public {
        uint256 id = _list(3, PRICE);

        vm.prank(bob);
        market.buy{value: PRICE * 2}(id, 2);

        assertEq(cards.balanceOf(bob, CARD), 2);
        assertEq(cards.balanceOf(address(market), CARD), 1);

        uint256 total = PRICE * 2;
        uint256 fee = (total * FEE_BPS) / 10_000;
        assertEq(market.proceeds(alice), total - fee);
        assertEq(market.proceeds(address(rewards)), fee);
    }

    function test_buy_partialFillLeavesListingOpen() public {
        uint256 id = _list(3, PRICE);
        vm.prank(bob);
        market.buy{value: PRICE}(id, 1);

        CardMarketplace.Listing memory listing = market.getListing(id);
        assertEq(listing.amount, 2);
        assertTrue(listing.active);
        assertTrue(market.isFillable(id));
    }

    function test_buy_fullFillClosesListing() public {
        uint256 id = _list(2, PRICE);
        vm.prank(bob);
        market.buy{value: PRICE * 2}(id, 2);

        CardMarketplace.Listing memory listing = market.getListing(id);
        assertEq(listing.amount, 0);
        assertFalse(listing.active);
        assertFalse(market.isFillable(id));
    }

    function test_buy_rejectsIncorrectPayment() public {
        uint256 id = _list(2, PRICE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CardMarketplace.IncorrectPayment.selector, PRICE, PRICE - 1));
        market.buy{value: PRICE - 1}(id, 1);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CardMarketplace.IncorrectPayment.selector, PRICE, PRICE + 1));
        market.buy{value: PRICE + 1}(id, 1);
    }

    function test_buy_rejectsMoreThanListed() public {
        uint256 id = _list(2, PRICE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CardMarketplace.InsufficientListingAmount.selector, 2, 3));
        market.buy{value: PRICE * 3}(id, 3);
    }

    function test_buy_rejectsSelfPurchase() public {
        uint256 id = _list(2, PRICE);
        vm.deal(alice, 10 ether);
        vm.prank(alice);
        vm.expectRevert(CardMarketplace.CannotBuyOwnListing.selector);
        market.buy{value: PRICE}(id, 1);
    }

    function test_buy_rejectsCancelledListing() public {
        uint256 id = _list(2, PRICE);
        vm.prank(alice);
        market.cancel(id);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CardMarketplace.ListingInactive.selector, id));
        market.buy{value: PRICE}(id, 1);
    }

    function test_buy_rejectsExpiredListing() public {
        vm.warp(1000);
        vm.prank(alice);
        uint256 id = market.list(CARD, 2, PRICE, uint64(block.timestamp + 100));
        vm.warp(block.timestamp + 101);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CardMarketplace.ListingExpired.selector, id));
        market.buy{value: PRICE}(id, 1);
        assertFalse(market.isFillable(id));
    }

    function test_buy_rejectsUnknownListing() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CardMarketplace.ListingNotFound.selector, uint256(9999)));
        market.buy{value: PRICE}(9999, 1);
    }

    function test_buy_rejectsZeroAmount() public {
        uint256 id = _list(2, PRICE);
        vm.prank(bob);
        vm.expectRevert(CardMarketplace.ZeroAmount.selector);
        market.buy{value: 0}(id, 0);
    }

    // ---- cancelling -------------------------------------------------------

    function test_cancel_returnsEscrowedCards() public {
        uint256 id = _list(3, PRICE);
        vm.prank(alice);
        market.cancel(id);
        assertEq(cards.balanceOf(alice, CARD), 10);
        assertEq(cards.balanceOf(address(market), CARD), 0);
    }

    function test_cancel_returnsOnlyTheUnsoldRemainder() public {
        uint256 id = _list(3, PRICE);
        vm.prank(bob);
        market.buy{value: PRICE}(id, 1);
        vm.prank(alice);
        market.cancel(id);
        assertEq(cards.balanceOf(alice, CARD), 9);
        assertEq(cards.balanceOf(bob, CARD), 1);
    }

    function test_cancel_rejectsNonSeller() public {
        uint256 id = _list(3, PRICE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CardMarketplace.NotSeller.selector, bob, alice));
        market.cancel(id);
    }

    function test_cancel_rejectsDoubleCancel() public {
        uint256 id = _list(3, PRICE);
        vm.startPrank(alice);
        market.cancel(id);
        vm.expectRevert(abi.encodeWithSelector(CardMarketplace.ListingInactive.selector, id));
        market.cancel(id);
        vm.stopPrank();
    }

    // ---- proceeds ---------------------------------------------------------

    function test_withdraw_paysOutOnce() public {
        uint256 id = _list(2, PRICE);
        vm.prank(bob);
        market.buy{value: PRICE * 2}(id, 2);

        uint256 owed = market.proceeds(alice);
        uint256 before = alice.balance;
        vm.prank(alice);
        market.withdraw();
        assertEq(alice.balance, before + owed);
        assertEq(market.proceeds(alice), 0);

        vm.prank(alice);
        vm.expectRevert(CardMarketplace.NothingToWithdraw.selector);
        market.withdraw();
    }

    function test_withdrawFor_pushesToTheOwedAccountOnly() public {
        uint256 id = _list(2, PRICE);
        vm.prank(bob);
        market.buy{value: PRICE * 2}(id, 2);

        uint256 owed = market.proceeds(alice);
        uint256 before = alice.balance;

        // Carol, who is owed nothing, triggers Alice's payout. The money goes
        // to Alice; Carol pays only the gas.
        vm.prank(carol);
        market.withdrawFor(alice);

        assertEq(alice.balance, before + owed);
        assertEq(market.proceeds(alice), 0);
    }

    function test_withdrawFor_rejectsEmptyAndZeroAddress() public {
        vm.expectRevert(CardMarketplace.ZeroAddress.selector);
        market.withdrawFor(address(0));
        vm.expectRevert(CardMarketplace.NothingToWithdraw.selector);
        market.withdrawFor(carol);
    }

    /**
     * @dev A seller whose `receive` reverts can never be paid — but that must
     *      not stop the *sale*, or such a seller could grief every buyer.
     */
    function test_rejectingSeller_cannotGriefTheBuyer() public {
        RejectingSeller seller = new RejectingSeller(address(market));
        _mint(address(seller), CARD, 2);
        vm.prank(address(seller));
        cards.setApprovalForAll(address(market), true);

        uint256 id = seller.listCard(CARD, 2, PRICE);

        vm.prank(bob);
        market.buy{value: PRICE * 2}(id, 2);
        assertEq(cards.balanceOf(bob, CARD), 2);

        // The seller's own withdrawal is what fails, and only for them.
        vm.expectRevert();
        seller.tryWithdraw();
    }

    /// @dev The reentrancy guard must stop a second `buy` from the receive hook.
    function test_reentrancy_buyIsBlocked() public {
        uint256 id = _list(5, PRICE);
        ReentrantBuyer attacker = new ReentrantBuyer(address(market));
        vm.deal(address(attacker), 10 ether);

        attacker.attack(id, 1, PRICE);

        assertFalse(attacker.reentered(), "reentrancy succeeded");
        assertEq(attacker.attempts(), 1, "hook should have fired exactly once");
        assertEq(cards.balanceOf(address(attacker), CARD), 1, "should have bought exactly one");
        assertEq(market.getListing(id).amount, 4);

        // It was the guard that stopped it, not a payment or balance mistake.
        assertEq(
            bytes4(attacker.lastError()),
            ReentrancyGuard.ReentrancyGuardReentrantCall.selector,
            "expected the reentrancy guard to be what rejected the second call"
        );
    }

    // ---- fees and admin ---------------------------------------------------

    function test_setFee_isCapped() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(CardMarketplace.FeeTooHigh.selector, uint96(1001)));
        market.setFee(1001, treasury);
    }

    function test_setFee_requiresOwner() public {
        vm.prank(alice);
        vm.expectRevert();
        market.setFee(100, treasury);
    }

    function test_setFee_appliesToFutureFillsOnly() public {
        uint256 id = _list(2, PRICE);
        vm.prank(bob);
        market.buy{value: PRICE}(id, 1);
        uint256 feeAtOldRate = market.proceeds(address(rewards));

        vm.prank(admin);
        market.setFee(1000, treasury);

        vm.prank(carol);
        market.buy{value: PRICE}(id, 1);

        // The buyer still paid the listed price; only the split changed.
        assertEq(market.proceeds(address(rewards)), feeAtOldRate);
        assertEq(market.proceeds(treasury), (PRICE * 1000) / 10_000);
    }

    function test_zeroFee_paysSellerEverything() public {
        vm.prank(admin);
        market.setFee(0, treasury);
        uint256 id = _list(1, PRICE);
        vm.prank(bob);
        market.buy{value: PRICE}(id, 1);
        assertEq(market.proceeds(alice), PRICE);
    }

    function test_pause_blocksTradingButNotExits() public {
        uint256 id = _list(3, PRICE);
        vm.prank(bob);
        market.buy{value: PRICE}(id, 1);

        vm.prank(admin);
        market.pause();

        vm.prank(bob);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        market.buy{value: PRICE}(id, 1);

        vm.prank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        market.list(CARD, 1, PRICE, 0);

        // Cancelling and withdrawing still work: a pause must not trap assets.
        vm.startPrank(alice);
        market.cancel(id);
        market.withdraw();
        vm.stopPrank();
        assertEq(cards.balanceOf(alice, CARD), 9);
    }

    function test_ownershipTransferIsTwoStep() public {
        vm.prank(admin);
        market.transferOwnership(carol);
        assertEq(market.owner(), admin);
        vm.prank(carol);
        market.acceptOwnership();
        assertEq(market.owner(), carol);
    }

    // ---- fuzz -------------------------------------------------------------

    function testFuzz_feeSplitNeverLosesWei(uint256 unitPrice, uint256 amount, uint96 fee) public {
        unitPrice = bound(unitPrice, 1, 100 ether);
        amount = bound(amount, 1, 10);
        fee = uint96(bound(fee, 0, market.MAX_FEE_BPS()));

        vm.prank(admin);
        market.setFee(fee, treasury);

        _mint(alice, 6, amount);
        vm.prank(alice);
        uint256 id = market.list(6, amount, unitPrice, 0);

        uint256 total = unitPrice * amount;
        vm.deal(bob, total);
        vm.prank(bob);
        market.buy{value: total}(id, amount);

        uint256 sellerCut = market.proceeds(alice);
        uint256 feeCut = market.proceeds(treasury);
        assertEq(sellerCut + feeCut, total, "wei went missing");
        assertLe(feeCut * 10_000, total * market.MAX_FEE_BPS(), "fee exceeded the ceiling");
    }

    function testFuzz_partialFillsSumToTheWhole(uint8 chunks) public {
        uint256 total = 10;
        chunks = uint8(bound(chunks, 1, total));
        uint256 id = _list(total, PRICE);

        uint256 bought;
        for (uint256 i = 0; i < chunks; ++i) {
            vm.prank(bob);
            market.buy{value: PRICE}(id, 1);
            bought += 1;
        }
        assertEq(cards.balanceOf(bob, CARD), bought);
        assertEq(market.getListing(id).amount, total - bought);
        assertEq(cards.balanceOf(address(market), CARD), total - bought);
    }
}
