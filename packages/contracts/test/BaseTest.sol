// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

import {CardCollection} from "../src/CardCollection.sol";
import {CardMarketplace} from "../src/CardMarketplace.sol";
import {RewardDistributor} from "../src/RewardDistributor.sol";

/// @dev Shared fixture: a deployed set of contracts wired the way `Deploy.s.sol` wires them.
abstract contract BaseTest is Test {
    CardCollection internal cards;
    CardMarketplace internal market;
    RewardDistributor internal rewards;

    address internal admin = makeAddr("admin");
    address internal treasury = makeAddr("treasury");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    uint256 internal signerKey;
    address internal signer;

    uint256 internal constant MAX_CARD_ID = 53;
    uint96 internal constant FEE_BPS = 250; // 2.5%

    function setUp() public virtual {
        (signer, signerKey) = makeAddrAndKey("voucher-signer");

        vm.startPrank(admin);
        cards = new CardCollection(admin, "ipfs://cards/", treasury, 500);
        cards.setMaxCardId(MAX_CARD_ID);

        rewards = new RewardDistributor(address(cards), admin);
        market = new CardMarketplace(address(cards), address(rewards), FEE_BPS, admin);

        cards.grantRole(cards.SIGNER_ROLE(), signer);
        cards.grantRole(cards.MINTER_ROLE(), admin);
        cards.grantRole(cards.MINTER_ROLE(), address(rewards));

        uint256[] memory ids = new uint256[](MAX_CARD_ID);
        uint256[] memory caps = new uint256[](MAX_CARD_ID);
        for (uint256 i = 0; i < MAX_CARD_ID; ++i) {
            ids[i] = i + 1;
            caps[i] = 100_000;
        }
        cards.setMaxSupplyBatch(ids, caps);
        vm.stopPrank();
    }

    // ---- helpers ----------------------------------------------------------

    function _mint(address to, uint256 cardId, uint256 amount) internal {
        vm.prank(admin);
        cards.mint(to, cardId, amount);
    }

    function _ids(uint256 a) internal pure returns (uint256[] memory out) {
        out = new uint256[](1);
        out[0] = a;
    }

    function _ids(uint256 a, uint256 b) internal pure returns (uint256[] memory out) {
        out = new uint256[](2);
        out[0] = a;
        out[1] = b;
    }

    function _signVoucher(
        address recipient,
        uint256[] memory cardIds,
        uint256[] memory amounts,
        uint256 nonce,
        uint256 deadline,
        uint256 key
    ) internal view returns (bytes memory) {
        bytes32 digest = cards.hashVoucher(recipient, cardIds, amounts, nonce, deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }
}
