// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev A USDC stand-in that also tells a receiving contract about the transfer, so tests can still
/// cover recipients that refuse money or call back in the middle of a payout.
contract TestToken is ERC20("USD Coin", "USDC") {
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (to.code.length == 0) return;
        (bool ok, bytes memory why) = to.call(abi.encodeWithSignature("tokensReceived()"));
        // contracts without the hook fail with no reason, which is fine
        if (!ok && why.length != 0) revert("rejected");
    }
}
