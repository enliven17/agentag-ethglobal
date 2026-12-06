// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Digests} from "../../src/v2/Digests.sol";

// TypeScript (packages/core/src/v2/digests.ts) and Solidity must produce the same digest for every
// action, or a signature made off-chain would never verify on-chain. digests.json is written by
// `pnpm --filter setup v2:fixtures`.
contract CrossCheckTest is Test {
    function test_everyActionDigestMatchesTypeScript() public view {
        string memory json = vm.readFile("test/fixtures/digests.json");
        assertTrue(vm.keyExistsJson(json, "[0].action"));
        for (uint256 i;; i++) {
            string memory k = string.concat("[", vm.toString(i), "]");
            if (!vm.keyExistsJson(json, string.concat(k, ".action"))) break;
            string memory action = vm.parseJsonString(json, string.concat(k, ".action"));
            bytes32 expected = vm.parseJsonBytes32(json, string.concat(k, ".digest"));
            bytes32 got = Digests.digest(
                vm.parseJsonUint(json, string.concat(k, ".chainId")),
                vm.parseJsonAddress(json, string.concat(k, ".target")),
                keccak256(bytes(action)),
                vm.parseJsonBytes32(json, string.concat(k, ".signer")),
                vm.parseJsonUint(json, string.concat(k, ".nonce")),
                vm.parseJsonBytes(json, string.concat(k, ".fields"))
            );
            assertEq(got, expected, action);
        }
    }
}
