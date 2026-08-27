// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC1155Receiver} from "@openzeppelin/contracts/token/ERC1155/IERC1155Receiver.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";

interface IMarketplace {
    function buy(uint256 listingId, uint256 amount) external payable;
    function withdraw() external;
    function cancel(uint256 listingId) external;
    function list(
        uint256 cardId,
        uint256 amount,
        uint256 unitPrice,
        uint64 expiresAt
    ) external returns (uint256);
}

/**
 * @dev Attempts to re-enter the marketplace from the ERC-1155 receive hook that
 *      fires while `buy` is still executing. If the reentrancy guard were
 *      missing, this would buy twice for one payment.
 */
contract ReentrantBuyer is IERC1155Receiver {
    IMarketplace public immutable market;
    uint256 public listingId;
    uint256 public unitPrice;
    uint256 public attempts;
    bool public reentered;
    bytes public lastError;

    constructor(address market_) {
        market = IMarketplace(market_);
    }

    receive() external payable {}

    function attack(uint256 listingId_, uint256 amount, uint256 unitPrice_) external payable {
        listingId = listingId_;
        unitPrice = unitPrice_;
        market.buy{value: unitPrice_ * amount}(listingId_, amount);
    }

    function onERC1155Received(
        address,
        address,
        uint256,
        uint256,
        bytes calldata
    ) external override returns (bytes4) {
        attempts += 1;
        // Re-enter with the *exact* price for one more copy, so the only thing
        // that can stop this is the reentrancy guard itself.
        if (attempts == 1 && address(this).balance >= unitPrice) {
            try market.buy{value: unitPrice}(listingId, 1) {
                reentered = true;
            } catch (bytes memory reason) {
                lastError = reason;
            }
        }
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(
        address,
        address,
        uint256[] calldata,
        uint256[] calldata,
        bytes calldata
    ) external pure override returns (bytes4) {
        return this.onERC1155BatchReceived.selector;
    }

    function supportsInterface(bytes4 interfaceId) external pure override returns (bool) {
        return interfaceId == type(IERC1155Receiver).interfaceId || interfaceId == type(IERC165).interfaceId;
    }
}

/// @dev A seller that refuses ETH. Proves pull payments cannot be griefed.
contract RejectingSeller is IERC1155Receiver {
    IMarketplace public immutable market;

    constructor(address market_) {
        market = IMarketplace(market_);
    }

    receive() external payable {
        revert("no thanks");
    }

    function listCard(uint256 cardId, uint256 amount, uint256 price) external returns (uint256) {
        return market.list(cardId, amount, price, 0);
    }

    function tryWithdraw() external {
        market.withdraw();
    }

    function onERC1155Received(
        address,
        address,
        uint256,
        uint256,
        bytes calldata
    ) external pure override returns (bytes4) {
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(
        address,
        address,
        uint256[] calldata,
        uint256[] calldata,
        bytes calldata
    ) external pure override returns (bytes4) {
        return this.onERC1155BatchReceived.selector;
    }

    function supportsInterface(bytes4 interfaceId) external pure override returns (bool) {
        return interfaceId == type(IERC1155Receiver).interfaceId || interfaceId == type(IERC165).interfaceId;
    }
}

interface IDistributor {
    function claim(
        uint256 seasonId,
        uint256 ethAmount,
        uint256[] calldata cardIds,
        uint256[] calldata amounts,
        bytes32[] calldata proof
    ) external;
}

/// @dev Re-enters `claim` from the ETH-receive callback at the end of a payout.
contract ReentrantClaimer {
    IDistributor public immutable distributor;
    uint256 public seasonId;
    uint256 public ethAmount;
    bytes32[] public storedProof;
    uint256 public attempts;
    bool public reentered;

    constructor(address distributor_) {
        distributor = IDistributor(distributor_);
    }

    function attack(uint256 seasonId_, uint256 ethAmount_, bytes32[] calldata proof_) external {
        seasonId = seasonId_;
        ethAmount = ethAmount_;
        storedProof = proof_;
        uint256[] memory empty = new uint256[](0);
        distributor.claim(seasonId_, ethAmount_, empty, empty, proof_);
    }

    receive() external payable {
        attempts += 1;
        if (attempts == 1) {
            uint256[] memory empty = new uint256[](0);
            try distributor.claim(seasonId, ethAmount, empty, empty, storedProof) {
                reentered = true;
            } catch {}
        }
    }
}
