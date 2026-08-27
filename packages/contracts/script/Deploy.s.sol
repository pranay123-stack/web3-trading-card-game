// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {stdJson} from "forge-std/StdJson.sol";

import {CardCollection} from "../src/CardCollection.sol";
import {CardMarketplace} from "../src/CardMarketplace.sol";
import {RewardDistributor} from "../src/RewardDistributor.sol";

/**
 * @notice Deploys the full contract set and wires the roles between them.
 *
 * @dev The supply table is read from `card-supply.json`, which is generated
 *      from the TypeScript card definitions. The card set has exactly one
 *      source of truth, and a card added there cannot be forgotten here.
 *
 *      Every parameter comes from the environment; nothing is hard-coded, so
 *      the same script deploys to anvil and to Sepolia unchanged.
 *
 * Required environment:
 *   PRIVATE_KEY              deployer key
 *   ADMIN_ADDRESS            receives DEFAULT_ADMIN_ROLE (defaults to deployer)
 *   VOUCHER_SIGNER_ADDRESS   backend key that signs starter-pack vouchers
 *   METADATA_BASE_URI        e.g. https://host/metadata/ or ipfs://<cid>/
 *   MARKETPLACE_FEE_BPS      basis points, <= 1000
 *   ROYALTY_BPS              basis points, <= 1000
 */
contract Deploy is Script {
    using stdJson for string;

    struct Deployment {
        CardCollection cards;
        CardMarketplace market;
        RewardDistributor rewards;
    }

    function run() external returns (Deployment memory deployment) {
        uint256 deployerKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);
        address admin = vm.envOr("ADMIN_ADDRESS", deployer);
        address voucherSigner = vm.envAddress("VOUCHER_SIGNER_ADDRESS");
        string memory metadataBaseUri = vm.envString("METADATA_BASE_URI");
        uint96 feeBps = uint96(vm.envOr("MARKETPLACE_FEE_BPS", uint256(250)));
        uint96 royaltyBps = uint96(vm.envOr("ROYALTY_BPS", uint256(500)));

        string memory supplyJson = vm.readFile("card-supply.json");
        uint256 maxCardId = supplyJson.readUint(".maxCardId");
        uint256[] memory ids = supplyJson.readUintArray(".ids");
        uint256[] memory caps = supplyJson.readUintArray(".caps");
        require(ids.length == caps.length, "supply table is malformed");
        require(ids.length > 0, "supply table is empty");

        console2.log("Deployer:      ", deployer);
        console2.log("Admin:         ", admin);
        console2.log("Voucher signer:", voucherSigner);
        console2.log("Cards in set:  ", ids.length);

        vm.startBroadcast(deployerKey);

        // The deployer holds admin during setup and hands it over at the end,
        // so a separate admin address never needs to send configuration
        // transactions of its own.
        CardCollection cards = new CardCollection(deployer, metadataBaseUri, admin, royaltyBps);
        cards.setMaxCardId(maxCardId);
        cards.setMaxSupplyBatch(ids, caps);
        cards.grantRole(cards.SIGNER_ROLE(), voucherSigner);

        RewardDistributor rewards = new RewardDistributor(address(cards), admin);

        // Marketplace fees are routed into the reward distributor: trading pays
        // for competition. See docs/ECONOMY.md.
        CardMarketplace market = new CardMarketplace(address(cards), address(rewards), feeBps, admin);

        cards.grantRole(cards.MINTER_ROLE(), address(rewards));

        // Hand every role over to the real admin, then drop the deployer's.
        cards.grantRole(cards.DEFAULT_ADMIN_ROLE(), admin);
        cards.grantRole(cards.PAUSER_ROLE(), admin);
        cards.grantRole(cards.URI_SETTER_ROLE(), admin);
        cards.grantRole(cards.SUPPLY_ADMIN_ROLE(), admin);
        if (admin != deployer) {
            cards.renounceRole(cards.SUPPLY_ADMIN_ROLE(), deployer);
            cards.renounceRole(cards.URI_SETTER_ROLE(), deployer);
            cards.renounceRole(cards.PAUSER_ROLE(), deployer);
            cards.renounceRole(cards.DEFAULT_ADMIN_ROLE(), deployer);
        }

        vm.stopBroadcast();

        _writeDeployment(address(cards), address(market), address(rewards), admin, voucherSigner);

        console2.log("CardCollection:   ", address(cards));
        console2.log("CardMarketplace:  ", address(market));
        console2.log("RewardDistributor:", address(rewards));

        deployment = Deployment({cards: cards, market: market, rewards: rewards});
    }

    function _writeDeployment(
        address cards,
        address market,
        address rewards,
        address admin,
        address voucherSigner
    ) private {
        string memory json = string.concat(
            '{\n  "chainId": ',
            vm.toString(block.chainid),
            ',\n  "blockNumber": ',
            vm.toString(block.number),
            ',\n  "contracts": {\n    "CardCollection": "',
            vm.toString(cards),
            '",\n    "CardMarketplace": "',
            vm.toString(market),
            '",\n    "RewardDistributor": "',
            vm.toString(rewards),
            '"\n  },\n  "admin": "',
            vm.toString(admin),
            '",\n  "voucherSigner": "',
            vm.toString(voucherSigner),
            '"\n}\n'
        );
        string memory path = string.concat("deployments/", vm.toString(block.chainid), ".json");
        vm.writeFile(path, json);
        console2.log("Wrote", path);
    }
}
