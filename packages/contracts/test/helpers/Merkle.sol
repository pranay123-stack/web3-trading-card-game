// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/**
 * @dev A minimal Merkle tree that matches OpenZeppelin's verifier: pairs are
 *      hashed commutatively (sorted), and an odd node is promoted unchanged.
 *      Used only by tests, to build the roots and proofs the real
 *      off-chain generator would produce.
 */
library Merkle {
    function hashPair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }

    function root(bytes32[] memory leaves) internal pure returns (bytes32) {
        require(leaves.length > 0, "no leaves");
        bytes32[] memory level = leaves;
        while (level.length > 1) {
            bytes32[] memory next = new bytes32[]((level.length + 1) / 2);
            for (uint256 i = 0; i < next.length; ++i) {
                uint256 left = i * 2;
                uint256 right = left + 1;
                next[i] = right < level.length ? hashPair(level[left], level[right]) : level[left];
            }
            level = next;
        }
        return level[0];
    }

    function proof(bytes32[] memory leaves, uint256 index) internal pure returns (bytes32[] memory) {
        require(index < leaves.length, "index out of range");
        bytes32[] memory path = new bytes32[](_depth(leaves.length));
        uint256 pathLength = 0;
        bytes32[] memory level = leaves;
        uint256 position = index;

        while (level.length > 1) {
            uint256 sibling = position % 2 == 0 ? position + 1 : position - 1;
            if (sibling < level.length) {
                path[pathLength++] = level[sibling];
            }
            bytes32[] memory next = new bytes32[]((level.length + 1) / 2);
            for (uint256 i = 0; i < next.length; ++i) {
                uint256 left = i * 2;
                uint256 right = left + 1;
                next[i] = right < level.length ? hashPair(level[left], level[right]) : level[left];
            }
            level = next;
            position /= 2;
        }

        bytes32[] memory trimmed = new bytes32[](pathLength);
        for (uint256 i = 0; i < pathLength; ++i) {
            trimmed[i] = path[i];
        }
        return trimmed;
    }

    function _depth(uint256 leafCount) private pure returns (uint256 depth) {
        uint256 size = leafCount;
        while (size > 1) {
            size = (size + 1) / 2;
            depth += 1;
        }
    }
}
