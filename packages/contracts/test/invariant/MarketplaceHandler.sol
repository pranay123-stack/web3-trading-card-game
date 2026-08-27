// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {CommonBase} from "forge-std/Base.sol";
import {StdCheats} from "forge-std/StdCheats.sol";
import {StdUtils} from "forge-std/StdUtils.sol";

import {CardCollection} from "../../src/CardCollection.sol";
import {CardMarketplace} from "../../src/CardMarketplace.sol";

/**
 * @dev Drives the marketplace with random-but-valid traffic so the invariant
 *      runner can look for a state where the escrow or the ledger stops adding
 *      up. Actors are a fixed small set so that listings genuinely get bought,
 *      cancelled and re-listed rather than every call touching a fresh address.
 */
contract MarketplaceHandler is CommonBase, StdCheats, StdUtils {
    CardCollection public immutable cards;
    CardMarketplace public immutable market;

    address[] public actors;
    uint256[] public listingIds;

    uint256 public constant CARD_ID = 5;

    uint256 public ghostListed;
    uint256 public ghostBought;
    uint256 public ghostCancelled;
    uint256 public ghostWithdrawn;

    constructor(CardCollection cards_, CardMarketplace market_, address[] memory actors_) {
        cards = cards_;
        market = market_;
        actors = actors_;
    }

    function _actor(uint256 seed) internal view returns (address) {
        return actors[seed % actors.length];
    }

    function list(uint256 actorSeed, uint256 amount, uint256 unitPrice) external {
        address actor = _actor(actorSeed);
        uint256 balance = cards.balanceOf(actor, CARD_ID);
        if (balance == 0) return;
        amount = bound(amount, 1, balance);
        unitPrice = bound(unitPrice, 1 gwei, 1 ether);

        vm.prank(actor);
        listingIds.push(market.list(CARD_ID, amount, unitPrice, 0));
        ghostListed += amount;
    }

    function buy(uint256 actorSeed, uint256 listingSeed, uint256 amount) external {
        if (listingIds.length == 0) return;
        uint256 listingId = listingIds[listingSeed % listingIds.length];
        CardMarketplace.Listing memory listing = market.getListing(listingId);
        if (!listing.active || listing.amount == 0) return;

        address actor = _actor(actorSeed);
        if (actor == listing.seller) return;
        amount = bound(amount, 1, listing.amount);
        uint256 cost = listing.unitPrice * amount;
        vm.deal(actor, cost);

        vm.prank(actor);
        market.buy{value: cost}(listingId, amount);
        ghostBought += amount;
    }

    function cancel(uint256 listingSeed) external {
        if (listingIds.length == 0) return;
        uint256 listingId = listingIds[listingSeed % listingIds.length];
        CardMarketplace.Listing memory listing = market.getListing(listingId);
        if (!listing.active) return;

        uint256 remaining = listing.amount;
        vm.prank(listing.seller);
        market.cancel(listingId);
        ghostCancelled += remaining;
    }

    function withdraw(uint256 actorSeed) external {
        address actor = _actor(actorSeed);
        uint256 owed = market.proceeds(actor);
        if (owed == 0) return;
        vm.prank(actor);
        market.withdraw();
        ghostWithdrawn += owed;
    }

    function listingCount() external view returns (uint256) {
        return listingIds.length;
    }

    function listingAt(uint256 index) external view returns (uint256) {
        return listingIds[index];
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }
}
