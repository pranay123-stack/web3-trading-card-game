// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

import {BaseTest} from "./BaseTest.sol";
import {CardCollection} from "../src/CardCollection.sol";

contract CardCollectionTest is BaseTest {
    // ---- metadata ---------------------------------------------------------

    function test_uri_isPerCardAndHumanReadable() public view {
        assertEq(cards.uri(1), "ipfs://cards/1.json");
        assertEq(cards.uri(53), "ipfs://cards/53.json");
    }

    function test_uri_revertsForUnknownCard() public {
        vm.expectRevert(abi.encodeWithSelector(CardCollection.UnknownCard.selector, 0));
        cards.uri(0);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.UnknownCard.selector, 54));
        cards.uri(54);
    }

    function test_setBaseURI_requiresRole() public {
        vm.prank(alice);
        vm.expectRevert();
        cards.setBaseURI("ipfs://evil/");

        vm.prank(admin);
        cards.setBaseURI("ipfs://v2/");
        assertEq(cards.uri(1), "ipfs://v2/1.json");
    }

    // ---- minting ----------------------------------------------------------

    function test_mint_requiresMinterRole() public {
        vm.prank(alice);
        vm.expectRevert();
        cards.mint(alice, 1, 1);
    }

    function test_mint_increasesBalanceAndSupply() public {
        _mint(alice, 1, 3);
        assertEq(cards.balanceOf(alice, 1), 3);
        assertEq(cards.totalSupply(1), 3);
    }

    function test_mint_rejectsUnknownCardId() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.UnknownCard.selector, 999));
        cards.mint(alice, 999, 1);
    }

    function test_mint_rejectsZeroAmount() public {
        vm.prank(admin);
        vm.expectRevert(CardCollection.ZeroAmount.selector);
        cards.mint(alice, 1, 0);
    }

    function test_mint_rejectsZeroAddress() public {
        vm.prank(admin);
        vm.expectRevert(CardCollection.ZeroAddress.selector);
        cards.mint(address(0), 1, 1);
    }

    function test_mint_enforcesSupplyCap() public {
        vm.prank(admin);
        cards.setMaxSupply(7, 10);
        _mint(alice, 7, 10);

        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.SupplyCapExceeded.selector, 7, 1, 0));
        cards.mint(alice, 7, 1);
    }

    function test_mint_rejectsCardWithNoCapConfigured() public {
        vm.startPrank(admin);
        cards.setMaxCardId(60);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.SupplyCapNotSet.selector, 54));
        cards.mint(alice, 54, 1);
        vm.stopPrank();
    }

    /// @dev The interesting one: a batch listing the same id twice must not slip
    ///      past the cap one entry at a time.
    function test_mintBatch_aggregatesDuplicateIdsAgainstTheCap() public {
        vm.prank(admin);
        cards.setMaxSupply(9, 5);

        uint256[] memory ids = _ids(9, 9);
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 3;
        amounts[1] = 3;

        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.SupplyCapExceeded.selector, 9, 6, 5));
        cards.mintBatch(alice, ids, amounts);
    }

    function test_mintBatch_rejectsMismatchedArrays() public {
        uint256[] memory ids = _ids(1, 2);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1;
        vm.prank(admin);
        vm.expectRevert(CardCollection.ArrayLengthMismatch.selector);
        cards.mintBatch(alice, ids, amounts);
    }

    function test_mintBatch_rejectsEmptyArrays() public {
        uint256[] memory ids = new uint256[](0);
        uint256[] memory amounts = new uint256[](0);
        vm.prank(admin);
        vm.expectRevert(CardCollection.EmptyArray.selector);
        cards.mintBatch(alice, ids, amounts);
    }

    // ---- supply configuration ---------------------------------------------

    function test_setMaxSupply_cannotDropBelowMinted() public {
        _mint(alice, 3, 50);
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.CapBelowMinted.selector, 3, 49, 50));
        cards.setMaxSupply(3, 49);
    }

    function test_setMaxCardId_onlyIncreases() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.UnknownCard.selector, 10));
        cards.setMaxCardId(10);
    }

    function test_remainingSupply_reportsHeadroom() public {
        vm.prank(admin);
        cards.setMaxSupply(4, 10);
        _mint(alice, 4, 4);
        assertEq(cards.remainingSupply(4), 6);
    }

    // ---- vouchers ---------------------------------------------------------

    function _starterVoucher(
        address to,
        uint256 nonce,
        uint256 deadline,
        uint256 key
    ) internal view returns (uint256[] memory ids, uint256[] memory amounts, bytes memory sig) {
        ids = _ids(1, 2);
        amounts = new uint256[](2);
        amounts[0] = 2;
        amounts[1] = 2;
        sig = _signVoucher(to, ids, amounts, nonce, deadline, key);
    }

    function test_redeemVoucher_mintsToRecipient() public {
        (uint256[] memory ids, uint256[] memory amounts, bytes memory sig) = _starterVoucher(
            alice,
            1,
            block.timestamp + 1 hours,
            signerKey
        );

        vm.prank(alice);
        cards.redeemVoucher(alice, ids, amounts, 1, block.timestamp + 1 hours, sig);

        assertEq(cards.balanceOf(alice, 1), 2);
        assertEq(cards.balanceOf(alice, 2), 2);
        assertTrue(cards.voucherUsed(alice, 1));
    }

    /// @dev Anyone may relay, but the cards can only land at `recipient`.
    function test_redeemVoucher_relayerGainsNothing() public {
        (uint256[] memory ids, uint256[] memory amounts, bytes memory sig) = _starterVoucher(
            alice,
            1,
            block.timestamp + 1 hours,
            signerKey
        );

        vm.prank(bob);
        cards.redeemVoucher(alice, ids, amounts, 1, block.timestamp + 1 hours, sig);

        assertEq(cards.balanceOf(alice, 1), 2);
        assertEq(cards.balanceOf(bob, 1), 0);
    }

    function test_redeemVoucher_rejectsReplay() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint256[] memory ids, uint256[] memory amounts, bytes memory sig) = _starterVoucher(
            alice,
            1,
            deadline,
            signerKey
        );

        vm.startPrank(alice);
        cards.redeemVoucher(alice, ids, amounts, 1, deadline, sig);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.VoucherAlreadyUsed.selector, 1));
        cards.redeemVoucher(alice, ids, amounts, 1, deadline, sig);
        vm.stopPrank();
    }

    function test_redeemVoucher_rejectsExpired() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint256[] memory ids, uint256[] memory amounts, bytes memory sig) = _starterVoucher(
            alice,
            1,
            deadline,
            signerKey
        );

        vm.warp(deadline + 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.VoucherExpired.selector, deadline));
        cards.redeemVoucher(alice, ids, amounts, 1, deadline, sig);
    }

    function test_redeemVoucher_rejectsSignatureFromNonSigner() public {
        (, uint256 attackerKey) = makeAddrAndKey("attacker");
        uint256 deadline = block.timestamp + 1 hours;
        (uint256[] memory ids, uint256[] memory amounts, bytes memory sig) = _starterVoucher(
            alice,
            1,
            deadline,
            attackerKey
        );

        vm.prank(alice);
        vm.expectRevert();
        cards.redeemVoucher(alice, ids, amounts, 1, deadline, sig);
    }

    /// @dev A voucher signed for Alice must not mint to Bob.
    function test_redeemVoucher_cannotBeRedirected() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint256[] memory ids, uint256[] memory amounts, bytes memory sig) = _starterVoucher(
            alice,
            1,
            deadline,
            signerKey
        );

        vm.prank(bob);
        vm.expectRevert();
        cards.redeemVoucher(bob, ids, amounts, 1, deadline, sig);
    }

    /// @dev Changing the amounts invalidates the signature.
    function test_redeemVoucher_cannotInflateAmounts() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint256[] memory ids, uint256[] memory amounts, bytes memory sig) = _starterVoucher(
            alice,
            1,
            deadline,
            signerKey
        );

        amounts[0] = 1000;
        vm.prank(alice);
        vm.expectRevert();
        cards.redeemVoucher(alice, ids, amounts, 1, deadline, sig);
    }

    function test_redeemVoucher_revokedSignerStopsWorking() public {
        uint256 deadline = block.timestamp + 1 hours;
        (uint256[] memory ids, uint256[] memory amounts, bytes memory sig) = _starterVoucher(
            alice,
            1,
            deadline,
            signerKey
        );

        // Read the role before the prank: `cards.SIGNER_ROLE()` is itself an
        // external call and would consume the single-call prank.
        bytes32 signerRole = cards.SIGNER_ROLE();
        vm.prank(admin);
        cards.revokeRole(signerRole, signer);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.InvalidSigner.selector, signer));
        cards.redeemVoucher(alice, ids, amounts, 1, deadline, sig);
    }

    function test_redeemVoucher_stillEnforcesSupplyCap() public {
        vm.prank(admin);
        cards.setMaxSupply(1, 1);

        uint256 deadline = block.timestamp + 1 hours;
        (uint256[] memory ids, uint256[] memory amounts, bytes memory sig) = _starterVoucher(
            alice,
            1,
            deadline,
            signerKey
        );

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.SupplyCapExceeded.selector, 1, 2, 1));
        cards.redeemVoucher(alice, ids, amounts, 1, deadline, sig);
    }

    function test_domainSeparator_isStable() public view {
        assertTrue(cards.domainSeparator() != bytes32(0));
    }

    // ---- pausing ----------------------------------------------------------

    function test_pause_blocksTransfers() public {
        _mint(alice, 1, 1);
        vm.prank(admin);
        cards.pause();

        vm.prank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        cards.safeTransferFrom(alice, bob, 1, 1, "");
    }

    function test_pause_requiresRole() public {
        vm.prank(alice);
        vm.expectRevert();
        cards.pause();
    }

    function test_unpause_restoresTransfers() public {
        _mint(alice, 1, 1);
        vm.startPrank(admin);
        cards.pause();
        cards.unpause();
        vm.stopPrank();

        vm.prank(alice);
        cards.safeTransferFrom(alice, bob, 1, 1, "");
        assertEq(cards.balanceOf(bob, 1), 1);
    }

    // ---- royalties --------------------------------------------------------

    function test_royalty_isReportedAndCapped() public {
        (address receiver, uint256 amount) = cards.royaltyInfo(1, 1 ether);
        assertEq(receiver, treasury);
        assertEq(amount, 0.05 ether);

        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(CardCollection.RoyaltyTooHigh.selector, uint96(1001)));
        cards.setDefaultRoyalty(treasury, 1001);
    }

    function test_supportsInterface_coversAllStandards() public view {
        assertTrue(cards.supportsInterface(0xd9b67a26)); // ERC-1155
        assertTrue(cards.supportsInterface(0x2a55205a)); // ERC-2981
        assertTrue(cards.supportsInterface(type(IAccessControl).interfaceId));
    }

    // ---- fuzz -------------------------------------------------------------

    function testFuzz_mintNeverExceedsCap(uint256 cardId, uint256 cap, uint256 amount) public {
        cardId = bound(cardId, 1, MAX_CARD_ID);
        cap = bound(cap, 1, 1_000_000);
        amount = bound(amount, 1, 2_000_000);

        vm.prank(admin);
        cards.setMaxSupply(cardId, cap);

        vm.prank(admin);
        if (amount > cap) {
            vm.expectRevert();
            cards.mint(alice, cardId, amount);
        } else {
            cards.mint(alice, cardId, amount);
            assertLe(cards.totalSupply(cardId), cap);
        }
    }

    function testFuzz_voucherNonceIsPerRecipient(uint96 nonce) public {
        uint256 deadline = block.timestamp + 1 hours;
        uint256[] memory ids = _ids(1);
        uint256[] memory amounts = _ids(1);

        bytes memory sigA = _signVoucher(alice, ids, amounts, nonce, deadline, signerKey);
        bytes memory sigB = _signVoucher(bob, ids, amounts, nonce, deadline, signerKey);

        vm.prank(alice);
        cards.redeemVoucher(alice, ids, amounts, nonce, deadline, sigA);
        // The same nonce is still available to a different recipient.
        vm.prank(bob);
        cards.redeemVoucher(bob, ids, amounts, nonce, deadline, sigB);

        assertEq(cards.balanceOf(alice, 1), 1);
        assertEq(cards.balanceOf(bob, 1), 1);
    }
}
