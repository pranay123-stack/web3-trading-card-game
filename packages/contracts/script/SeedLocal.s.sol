// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {stdJson} from "forge-std/StdJson.sol";

import {CardCollection} from "../src/CardCollection.sol";
import {CardMarketplace} from "../src/CardMarketplace.sol";

/**
 * @notice Local-only convenience: mints a spread of cards to the default anvil
 *         accounts and opens a few marketplace listings, so a fresh checkout
 *         has something to look at without playing through a season first.
 *
 * @dev Refuses to run on any chain other than a local one. Handing out free
 *      cards on a public testnet would make every supply number meaningless.
 */
contract SeedLocal is Script {
    using stdJson for string;

    function run() external {
        require(block.chainid == 31337 || block.chainid == 1337, "SeedLocal: local chains only");

        uint256 deployerKey = vm.envUint("PRIVATE_KEY");
        string memory deployJson = vm.readFile(
            string.concat("deployments/", vm.toString(block.chainid), ".json")
        );
        CardCollection cards = CardCollection(deployJson.readAddress(".contracts.CardCollection"));
        CardMarketplace market = CardMarketplace(deployJson.readAddress(".contracts.CardMarketplace"));

        address alice = vm.addr(deployerKey);
        address bob = vm.envOr("SEED_SECOND_ACCOUNT", address(0x70997970C51812dc3A010C7d01b50e0d17dc79C8));

        vm.startBroadcast(deployerKey);
        cards.grantRole(cards.MINTER_ROLE(), alice);

        uint256[] memory ids = new uint256[](8);
        uint256[] memory amounts = new uint256[](8);
        uint16[8] memory picks = [uint16(1), 8, 10, 17, 18, 26, 41, 50];
        for (uint256 i = 0; i < picks.length; ++i) {
            ids[i] = picks[i];
            amounts[i] = 2;
        }
        cards.mintBatch(alice, ids, amounts);
        cards.mintBatch(bob, ids, amounts);

        cards.setApprovalForAll(address(market), true);
        market.list(10, 1, 0.05 ether, 0);
        market.list(18, 1, 0.12 ether, 0);
        market.list(50, 1, 0.2 ether, 0);
        vm.stopBroadcast();

        console2.log("Seeded local marketplace with 3 listings for", alice);
    }
}
