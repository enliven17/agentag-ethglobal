// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {AgentMandate} from "../src/AgentMandate.sol";
import {WebAuthn} from "@openzeppelin/contracts/utils/cryptography/WebAuthn.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

contract AgentMandateTest is Test {
    uint256 constant N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551;
    uint256 constant PK = 0xA11CE;
    uint256 constant MALLORY = 0xBADBAD;

    AgentMandate mandate;
    address agent = address(0xA6E7);

    function setUp() public {
        vm.warp(1_000_000);
        mandate = new AgentMandate();
    }

    function _key(uint256 pk) internal returns (bytes32 qx, bytes32 qy) {
        (uint256 x, uint256 y) = vm.publicKeyP256(pk);
        return (bytes32(x), bytes32(y));
    }

    // builds a WebAuthn assertion the way a browser passkey would
    function _sign(uint256 pk, bytes32 digest) internal returns (WebAuthn.WebAuthnAuth memory auth) {
        string memory clientData = string.concat(
            '{"type":"webauthn.get","challenge":"',
            Base64.encodeURL(abi.encodePacked(digest)),
            '","origin":"http://localhost:3000","crossOrigin":false}'
        );
        bytes memory authData = abi.encodePacked(sha256("localhost"), uint8(0x05), uint32(1));
        bytes32 h = sha256(abi.encodePacked(authData, sha256(bytes(clientData))));
        (bytes32 r, bytes32 s) = vm.signP256(pk, h);
        if (uint256(s) > N / 2) s = bytes32(N - uint256(s));
        auth = WebAuthn.WebAuthnAuth(r, s, 23, 1, authData, clientData);
    }

    function _issue(uint256 pk, address a, uint128 cap, uint64 expiry, string memory scope) internal {
        (bytes32 qx, bytes32 qy) = _key(pk);
        bytes32 owner = mandate.ownerId(qx, qy);
        mandate.issue(qx, qy, a, cap, expiry, scope, _sign(pk, mandate.issueDigest(owner, a, cap, expiry, scope)));
    }

    function test_issueAndRead() public {
        _issue(PK, agent, 50e6, uint64(block.timestamp + 7 days), "shop.example,api.example");
        AgentMandate.Mandate memory m = mandate.mandateOf(agent);
        (bytes32 qx, bytes32 qy) = _key(PK);
        assertEq(m.owner, mandate.ownerId(qx, qy));
        assertEq(m.cap, 50e6);
        assertEq(m.scope, "shop.example,api.example");
        assertTrue(mandate.isActive(agent));
    }

    function test_expires() public {
        _issue(PK, agent, 1, uint64(block.timestamp + 1 days), "");
        vm.warp(block.timestamp + 1 days);
        assertFalse(mandate.isActive(agent));
    }

    function test_rejectsWrongSigner() public {
        (bytes32 qx, bytes32 qy) = _key(PK);
        bytes32 owner = mandate.ownerId(qx, qy);
        uint64 exp = uint64(block.timestamp + 1 days);
        WebAuthn.WebAuthnAuth memory auth = _sign(MALLORY, mandate.issueDigest(owner, agent, 1, exp, ""));
        vm.expectRevert(AgentMandate.BadSignature.selector);
        mandate.issue(qx, qy, agent, 1, exp, "", auth);
    }

    function test_rejectsReplay() public {
        (bytes32 qx, bytes32 qy) = _key(PK);
        bytes32 owner = mandate.ownerId(qx, qy);
        uint64 exp = uint64(block.timestamp + 1 days);
        WebAuthn.WebAuthnAuth memory auth = _sign(PK, mandate.issueDigest(owner, agent, 1, exp, ""));
        mandate.issue(qx, qy, agent, 1, exp, "", auth);
        vm.expectRevert(AgentMandate.BadSignature.selector);
        mandate.issue(qx, qy, agent, 1, exp, "", auth);
    }

    function test_otherOwnerCannotTakeAgent() public {
        _issue(PK, agent, 1, uint64(block.timestamp + 1 days), "");
        (bytes32 qx, bytes32 qy) = _key(MALLORY);
        bytes32 owner = mandate.ownerId(qx, qy);
        uint64 exp = uint64(block.timestamp + 1 days);
        WebAuthn.WebAuthnAuth memory auth = _sign(MALLORY, mandate.issueDigest(owner, agent, 1, exp, ""));
        vm.expectRevert(AgentMandate.AgentTaken.selector);
        mandate.issue(qx, qy, agent, 1, exp, "", auth);
    }

    function test_revoke() public {
        _issue(PK, agent, 1, uint64(block.timestamp + 1 days), "");
        (bytes32 qx, bytes32 qy) = _key(PK);
        bytes32 owner = mandate.ownerId(qx, qy);
        mandate.revoke(qx, qy, agent, _sign(PK, mandate.revokeDigest(owner, agent)));
        assertFalse(mandate.isActive(agent));
    }
}
