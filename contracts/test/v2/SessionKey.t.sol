// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {V2TestBase} from "./V2TestBase.sol";
import {Digests} from "../../src/v2/Digests.sol";
import {MandateVault} from "../../src/v2/MandateVault.sol";
import {OwnerRegistry} from "../../src/v2/OwnerRegistry.sol";

/// What the cheap key can and cannot do. If it is stolen, this file is the damage report.
contract SessionKeyTest is V2TestBase {
    MandateVault internal vault;
    bytes32 internal constant NAME = keccak256("agent.eth");
    uint256 internal constant OTHER_PK = 0xBAD;

    function setUp() public override {
        super.setUp();
        vault = new MandateVault(verifier, registry, 1 days);
        token.approve(address(vault), type(uint256).max);
        registry.setVault(address(vault));
        _enroll(1e15);
        _merchant(merchant1, PAY_TO_1);
        _merchant(merchant2, PAY_TO_2);
        _approve(merchant1, true);
        _approve(merchant2, true);
        vault.deposit(agent, 10_000_000);
        _issueTo(session, _bindSig());
    }

    function test_everythingMovesTheRegistryToken() public view {
        assertEq(address(vault.asset()), address(token));
        assertEq(token.balanceOf(address(vault)), 10_000_000);
        assertEq(vault.mandateOf(agent).sessionKey, session);
    }

    function test_mandateNeedsASessionKey() public {
        uint64 expiry = uint64(block.timestamp + 1 days);
        vm.expectRevert(MandateVault.InvalidSessionKey.selector);
        vault.issue(owner, agent, NAME, 1, expiry, _ids(), address(0), "", "");
    }

    function test_ownerSignatureCoversTheSessionKey() public {
        uint64 expiry = uint64(block.timestamp + 1 days);
        bytes memory sig = _issueSig(session, expiry);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 5_000_000, expiry, _ids(), vm.addr(OTHER_PK), sig, "");
    }

    function test_onlyTheNamedKeyOpensTabsAndPays() public {
        (uint64 expiry, bytes32 d) = _openDigest(0, merchant1, 1000);
        bytes memory wrong = _signWith(OTHER_PK, d);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.openTab(agent, 0, merchant1, 1000, expiry, wrong);
        // the agent's own ML-DSA signature is not a session signature either
        bytes memory pq = _sig(address(vault), Digests.PAY, agent, 0, abi.encode(merchant1, uint128(1)));
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.pay(agent, merchant1, 1, 0, pq);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.pay(agent, merchant1, 1, 0, "");
    }

    function test_highSSignatureIsRejected() public {
        (uint64 expiry, bytes32 d) = _openDigest(0, merchant1, 1000);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(SESSION_PK, d);
        uint256 n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
        bytes memory twin = abi.encodePacked(r, bytes32(n - uint256(s)), v == 27 ? uint8(28) : uint8(27));
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.openTab(agent, 0, merchant1, 1000, expiry, twin);
    }

    function test_stolenKeyCannotTakeMoneyOutOrChangeTheMandate() public {
        bytes32 d = Digests.digest(
            block.chainid,
            address(vault),
            Digests.WITHDRAW_AGENT,
            owner,
            0,
            abi.encode(agent, address(this), uint256(1))
        );
        bytes memory sig = _signWith(SESSION_PK, d);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.withdraw(owner, agent, address(this), 1, sig);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.revoke(owner, agent, sig);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.issue(owner, agent, NAME, 5_000_000, uint64(block.timestamp + 1 days), _ids(), session, sig, "");
    }

    function test_stolenKeyIsHeldToMerchantCapAndDailyLimit() public {
        (uint64 expiry, bytes32 d) = _openDigest(0, merchant2, 1000);
        bytes memory sig = _signWith(SESSION_PK, d);
        vm.expectRevert(MandateVault.MerchantNotAllowed.selector);
        vault.openTab(agent, 0, merchant2, 1000, expiry, sig);
        (expiry, d) = _openDigest(0, merchant1, 5_000_001);
        sig = _signWith(SESSION_PK, d);
        vm.expectRevert(MandateVault.OverCap.selector);
        vault.openTab(agent, 0, merchant1, 5_000_001, expiry, sig);
        // a new owner's daily limit is 1_000_000 whatever the cap says
        (expiry, d) = _openDigest(0, merchant1, 1_000_001);
        sig = _signWith(SESSION_PK, d);
        vm.expectRevert(abi.encodeWithSelector(OwnerRegistry.OverTierLimit.selector, uint128(1_000_000)));
        vault.openTab(agent, 0, merchant1, 1_000_001, expiry, sig);
    }

    function test_revokingStopsTheKey() public {
        vault.revoke(owner, agent, _sig(address(vault), Digests.REVOKE, owner, vault.nonces(owner), abi.encode(agent)));
        (uint64 expiry, bytes32 d) = _openDigest(0, merchant1, 1000);
        bytes memory sig = _signWith(SESSION_PK, d);
        vm.expectRevert(MandateVault.MandateInactive.selector);
        vault.openTab(agent, 0, merchant1, 1000, expiry, sig);
    }

    function test_newKeyReplacesTheOldOneButOpenTabsKeepTheirs() public {
        (uint64 expiry, bytes32 d) = _openDigest(0, merchant1, 1000);
        bytes32 id = vault.openTab(agent, 0, merchant1, 1000, expiry, _signWith(SESSION_PK, d));
        _issueTo(vm.addr(OTHER_PK), "");
        (expiry, d) = _openDigest(1, merchant1, 1000);
        bytes memory old = _signWith(SESSION_PK, d);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.openTab(agent, 1, merchant1, 1000, expiry, old);
        vault.openTab(agent, 1, merchant1, 1000, expiry, _signWith(OTHER_PK, d));
        // the merchant holds vouchers signed by the old key and must still be paid
        bytes32 v =
            Digests.digest(block.chainid, address(vault), Digests.VOUCHER, agent, 0, abi.encode(id, uint128(700)));
        bytes memory notTheirs = _signWith(OTHER_PK, v);
        vm.expectRevert(MandateVault.BadSignature.selector);
        vault.closeTab(id, 700, notTheirs);
        vault.closeTab(id, 700, _signWith(SESSION_PK, v));
        assertEq(token.balanceOf(PAY_TO_1), 700);
    }

    function test_openTabIsCheap() public {
        (uint64 expiry, bytes32 d) = _openDigest(0, merchant1, 1000);
        bytes memory sig = _signWith(SESSION_PK, d);
        uint256 before = gasleft();
        vault.openTab(agent, 0, merchant1, 1000, expiry, sig);
        // was 5.6 million with an ML-DSA-87 signature
        assertLt(before - gasleft(), 300_000);
    }

    function test_registryNeedsARealToken() public {
        vm.expectRevert(OwnerRegistry.InvalidConfig.selector);
        new OwnerRegistry(verifier, governor, _config(), IERC20(address(0xDEAD)));
    }

    function _ids() internal view returns (bytes32[] memory ids) {
        ids = new bytes32[](1);
        ids[0] = merchant1;
    }

    function _bindSig() internal view returns (bytes memory) {
        return _sig(address(vault), Digests.BIND_AGENT, agent, 0, abi.encode(owner));
    }

    function _issueSig(address key, uint64 expiry) internal view returns (bytes memory) {
        return _sig(
            address(vault),
            Digests.ISSUE,
            owner,
            vault.nonces(owner),
            abi.encode(agent, NAME, uint128(5_000_000), expiry, _ids(), key)
        );
    }

    function _issueTo(address key, bytes memory bind) internal {
        uint64 expiry = uint64(block.timestamp + 1 days);
        vault.issue(owner, agent, NAME, 5_000_000, expiry, _ids(), key, _issueSig(key, expiry), bind);
    }

    function _openDigest(uint256 nonce, bytes32 merchant, uint128 amount)
        internal
        view
        returns (uint64 expiry, bytes32 d)
    {
        expiry = uint64(block.timestamp + 1 hours);
        d = Digests.digest(
            block.chainid, address(vault), Digests.OPEN_TAB, agent, nonce, abi.encode(merchant, amount, expiry)
        );
    }
}
