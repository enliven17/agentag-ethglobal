// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Digests} from "../../src/v2/Digests.sol";

contract DigestsTest is Test {
    function test_digestMatchesEncoding() public pure {
        bytes memory fields = abi.encode(address(0x1234), uint128(17));
        bytes32 expected = keccak256(
            abi.encode(
                keccak256("agentag.v2"),
                uint256(11155111),
                address(0x5678),
                keccak256("pay"),
                bytes32(uint256(9)),
                uint256(3),
                keccak256(fields)
            )
        );
        assertEq(Digests.digest(11155111, address(0x5678), Digests.PAY, bytes32(uint256(9)), 3, fields), expected);
    }

    function test_actionConstants() public pure {
        assertEq(Digests.TAG, keccak256("agentag.v2"));
        assertEq(Digests.ENROLL, keccak256("enroll"));
        assertEq(Digests.MERCHANT_ENROLL, keccak256("merchant-enroll"));
        assertEq(Digests.APPROVE_MERCHANT, keccak256("approve-merchant"));
        assertEq(Digests.REPORT, keccak256("report"));
        assertEq(Digests.BIND_AGENT, keccak256("bind-agent"));
        assertEq(Digests.ISSUE, keccak256("issue"));
        assertEq(Digests.REVOKE, keccak256("revoke"));
        assertEq(Digests.WITHDRAW_AGENT, keccak256("withdraw-agent"));
        assertEq(Digests.PAY, keccak256("pay"));
    }

    function test_newActionsAndTabId() public pure {
        assertEq(Digests.UNBOND, keccak256("unbond"));
        assertEq(Digests.WITHDRAW_BOND, keccak256("withdraw-bond"));
        assertEq(Digests.APPEAL, keccak256("appeal"));
        assertEq(Digests.RESOLVE, keccak256("resolve"));
        assertEq(Digests.APPROVE_ATTESTER, keccak256("approve-attester"));
        assertEq(Digests.ATTEST, keccak256("attest"));
        assertEq(Digests.OPEN_TAB, keccak256("open-tab"));
        assertEq(Digests.VOUCHER, keccak256("voucher"));
        assertEq(Digests.tabId(bytes32(uint256(9)), 42), keccak256(abi.encode(bytes32(uint256(9)), uint256(42))));
    }

    function test_domainSeparation() public pure {
        bytes32 signer = keccak256("key");
        bytes32 d = Digests.digest(1, address(1), Digests.PAY, signer, 0, "");
        assertNotEq(d, Digests.digest(2, address(1), Digests.PAY, signer, 0, ""));
        assertNotEq(d, Digests.digest(1, address(2), Digests.PAY, signer, 0, ""));
        assertNotEq(d, Digests.digest(1, address(1), Digests.ISSUE, signer, 0, ""));
        assertNotEq(d, Digests.digest(1, address(1), Digests.PAY, bytes32(0), 0, ""));
        assertNotEq(d, Digests.digest(1, address(1), Digests.PAY, signer, 1, ""));
        assertNotEq(d, Digests.digest(1, address(1), Digests.PAY, signer, 0, hex"00"));
    }
}
