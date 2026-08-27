// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

import {CardCollection} from "../../src/CardCollection.sol";
import {CardMarketplace} from "../../src/CardMarketplace.sol";
import {MarketplaceHandler} from "./MarketplaceHandler.sol";

/**
 * @dev The two properties the marketplace must never violate, whatever sequence
 *      of listings, partial fills, cancellations and withdrawals it is put
 *      through:
 *
 *      1. It holds exactly the cards its open listings claim to hold — never
 *         fewer (it could not honour a purchase) and never more (someone's
 *         cards would be stranded).
 *      2. It holds exactly the ETH it still owes — no wei created, none lost.
 */
contract MarketplaceInvariantTest is Test {
    CardCollection internal cards;
    CardMarketplace internal market;
    MarketplaceHandler internal handler;

    address internal admin = makeAddr("admin");
    address internal treasury = makeAddr("treasury");
    address[] internal actors;

    function setUp() public {
        actors.push(makeAddr("actor1"));
        actors.push(makeAddr("actor2"));
        actors.push(makeAddr("actor3"));

        vm.startPrank(admin);
        cards = new CardCollection(admin, "ipfs://cards/", treasury, 500);
        cards.setMaxCardId(53);
        cards.setMaxSupply(5, 1_000_000);
        cards.grantRole(cards.MINTER_ROLE(), admin);
        market = new CardMarketplace(address(cards), treasury, 250, admin);
        for (uint256 i = 0; i < actors.length; ++i) {
            cards.mint(actors[i], 5, 100);
        }
        vm.stopPrank();

        for (uint256 i = 0; i < actors.length; ++i) {
            vm.prank(actors[i]);
            cards.setApprovalForAll(address(market), true);
        }

        handler = new MarketplaceHandler(cards, market, actors);
        targetContract(address(handler));

        bytes4[] memory selectors = new bytes4[](4);
        selectors[0] = MarketplaceHandler.list.selector;
        selectors[1] = MarketplaceHandler.buy.selector;
        selectors[2] = MarketplaceHandler.cancel.selector;
        selectors[3] = MarketplaceHandler.withdraw.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
    }

    /// forge-config: default.invariant.runs = 64
    function invariant_escrowMatchesOpenListings() public view {
        uint256 escrowed;
        uint256 count = handler.listingCount();
        for (uint256 i = 0; i < count; ++i) {
            CardMarketplace.Listing memory listing = market.getListing(handler.listingAt(i));
            if (listing.active) escrowed += listing.amount;
        }
        assertEq(
            cards.balanceOf(address(market), handler.CARD_ID()),
            escrowed,
            "escrowed cards do not match open listings"
        );
    }

    /// forge-config: default.invariant.runs = 64
    function invariant_ethHeldMatchesProceedsOwed() public view {
        uint256 owed = market.proceeds(treasury);
        uint256 actorCount = handler.actorCount();
        for (uint256 i = 0; i < actorCount; ++i) {
            owed += market.proceeds(handler.actors(i));
        }
        assertEq(address(market).balance, owed, "marketplace ETH does not match what it owes");
    }

    /// forge-config: default.invariant.runs = 64
    function invariant_cardsAreConserved() public view {
        uint256 total = cards.balanceOf(address(market), handler.CARD_ID());
        uint256 actorCount = handler.actorCount();
        for (uint256 i = 0; i < actorCount; ++i) {
            total += cards.balanceOf(handler.actors(i), handler.CARD_ID());
        }
        assertEq(total, cards.totalSupply(handler.CARD_ID()), "cards were created or destroyed");
    }
}
