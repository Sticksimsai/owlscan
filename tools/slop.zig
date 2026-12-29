// Finds Solana addresses that end in "sLop" (base58 has no lowercase l).
// It walks outwards from a starting point and only looks at public keys, so no secret ever comes in here:
// lib/vanity.js keeps the secret and checks every find.
// Build: python3 -m ziglang build-exe tools/slop.zig -target wasm32-freestanding -O ReleaseFast -fno-entry -rdynamic -fstrip -femit-bin=lib/slop.wasm
const std = @import("std");
const Fe = std.crypto.ecc.Edwards25519.Fe;
const N = 512;
const M: u64 = 58 * 58 * 58 * 58;

export var buf: [96]u8 = undefined; // in: start x, start y. out: nothing
var want: u64 = 0;
var tx: [N]Fe = undefined;
var ty: [N]Fe = undefined;
var td: [N]Fe = undefined; // d * x * y
var sx: Fe = undefined; // one whole step, (2N + 1) * G
var sy: Fe = undefined;
var x: Fe = undefined;
var y: Fe = undefined;
var num: [2 * N]Fe = undefined;
var den: [2 * N]Fe = undefined;
var acc: [2 * N]Fe = undefined;

const Pt = struct { x: Fe, y: Fe };
fn add(ax: Fe, ay: Fe, bx: Fe, by: Fe) Pt {
    const a = ax.mul(bx);
    const b = ay.mul(by);
    const t = a.mul(b).mul(Fe.edwards25519d);
    return .{ .x = ax.mul(by).add(ay.mul(bx)).mul(Fe.one.add(t).invert()), .y = b.add(a).mul(Fe.one.sub(t).invert()) };
}
export fn at() [*]u8 {
    return &buf;
}
export fn table(target: u32) void {
    want = target;
    const g = std.crypto.ecc.Edwards25519.basePoint; // affine: z is 1
    var p = Pt{ .x = g.x, .y = g.y };
    for (0..N) |i| {
        tx[i] = p.x;
        ty[i] = p.y;
        td[i] = p.x.mul(p.y).mul(Fe.edwards25519d);
        if (i + 1 < N) p = add(p.x, p.y, g.x, g.y);
    }
    const twice = add(p.x, p.y, p.x, p.y);
    const s = add(twice.x, twice.y, g.x, g.y);
    sx = s.x;
    sy = s.y;
}
export fn start() void {
    x = Fe.fromBytes(buf[0..32].*);
    y = Fe.fromBytes(buf[32..64].*);
}
// Looks at 2N points around the current one, each with both signs, then moves on.
// Returns 0, or 1 + 2 * index + sign. Even indexes are +(i/2 + 1), odd ones are -(i/2 + 1).
export fn step() u32 {
    const xy = x.mul(y);
    for (0..N) |i| {
        const a = x.mul(tx[i]);
        const b = y.mul(ty[i]);
        const t = xy.mul(td[i]);
        num[2 * i] = b.add(a);
        den[2 * i] = Fe.one.sub(t);
        num[2 * i + 1] = b.sub(a);
        den[2 * i + 1] = Fe.one.add(t);
    }
    acc[0] = den[0];
    for (1..2 * N) |i| acc[i] = acc[i - 1].mul(den[i]);
    var inv = acc[2 * N - 1].invert();
    var found: u32 = 0;
    var i: usize = 2 * N;
    while (i > 0) {
        i -= 1;
        const one = if (i > 0) inv.mul(acc[i - 1]) else inv;
        inv = inv.mul(den[i]);
        const b = num[i].mul(one).toBytes();
        var r: u64 = 0;
        for (0..8) |k| r = ((r << 32) | std.mem.readInt(u32, b[4 * k ..][0..4], .big)) % M;
        if (r == want) found = @intCast(1 + 2 * i);
        if ((r + 128) % M == want) found = @intCast(2 + 2 * i);
    }
    const p = add(x, y, sx, sy);
    x = p.x;
    y = p.y;
    return found;
}
