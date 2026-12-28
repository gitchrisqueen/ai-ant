#!/usr/bin/env python3
"""Fit the 59 founder weights (genes 8..66) for brain kind 1 to copy kind 0 rules.

Uses only the Python standard library and a fixed seed so the weights in
core/brain.blood can be reproduced deterministically.
"""

import math
import random
import struct

# Default founder trait centers (genes 0..7); decide uses only 6 and 7.
DEFAULT_SCENT_PULL = 0.70
DEFAULT_TRAIL = 0.75


def f32(x: float) -> float:
    return struct.unpack("f", struct.pack("f", x))[0]


def clamp(x: float, lo: float, hi: float) -> float:
    return lo if x < lo else (hi if x > hi else x)


def fast_tanh_f32(x: float) -> float:
    """Padé [7/6] rational tanh clamped at +/-4.97, matching core/brain.blood."""
    x = f32(x)
    if math.isnan(x):
        return 0.0
    if x >= 4.97:
        return 1.0
    if x <= -4.97:
        return -1.0
    x2 = f32(x * x)
    num = f32(x * f32(135135.0 + f32(x2 * f32(17325.0 + f32(x2 * f32(378.0 + x2))))))
    den = f32(135135.0 + f32(x2 * f32(62370.0 + f32(x2 * f32(3150.0 + f32(28.0 * x2))))))
    return clamp(f32(num / den), -1.0, 1.0)


def rules_decide(obs, scent_pull=DEFAULT_SCENT_PULL, trail=DEFAULT_TRAIL):
    """Kind 0 hand-written rules matching core/brain.blood."""
    s_left, s_ahead, s_right, nest_sin, nest_cos, food_sin, food_cos, carrying, energy, crowding = obs
    scent_turn = clamp(2.5 * scent_pull * (s_right - s_left), -1.0, 1.0)
    if carrying >= 0.5:
        nest_turn = clamp((1.6 - 0.8 * nest_cos) * nest_sin, -1.0, 1.0)
        turn = clamp(0.65 * nest_turn + 0.85 * scent_turn, -1.0, 1.0)
    else:
        if abs(food_sin) + abs(food_cos) > 0.01:
            turn = clamp((1.8 - 0.9 * food_cos) * food_sin, -1.0, 1.0)
        else:
            turn = scent_turn
    speed = clamp(0.92 - 0.22 * abs(turn) - 0.20 * crowding, 0.25, 1.0)
    scent = clamp(trail * (0.45 + 0.55 * carrying), 0.0, 1.0)
    return (turn, speed, scent)


def net_decide_f32(w, obs):
    """Kind 1 network (10 -> 4 -> 3, fast_tanh) matching core/brain.blood."""
    wf = [f32(v) for v in w]
    of = [f32(v) for v in obs]
    h = [0.0] * 4
    for j in range(4):
        s = wf[40 + j]
        base = j * 10
        for i in range(10):
            s = f32(s + f32(wf[base + i] * of[i]))
        h[j] = fast_tanh_f32(s)
    out = [0.0] * 3
    for k in range(3):
        s = wf[56 + k]
        base = 44 + k * 4
        for j in range(4):
            s = f32(s + f32(wf[base + j] * h[j]))
        t = fast_tanh_f32(s)
        out[k] = t if k == 0 else f32(f32(t + 1.0) * 0.5)
    return (out[0], out[1], out[2])


def make_dataset(pairs: int, seed: int):
    """Generate left-right mirrored observation pairs covering foraging states."""
    rng = random.Random(seed)
    data = []
    for _ in range(pairs):
        carrying = 1.0 if rng.random() < 0.5 else 0.0
        if rng.random() < 0.25:
            s_left = s_ahead = s_right = 0.0
        else:
            s_left = rng.random() ** 1.5
            s_ahead = rng.random() ** 1.5
            s_right = rng.random() ** 1.5
        na = rng.uniform(-math.pi, math.pi)
        nest_sin, nest_cos = math.sin(na), math.cos(na)
        if rng.random() < 0.35:
            fa = rng.uniform(-math.pi, math.pi)
            food_sin, food_cos = math.sin(fa), math.cos(fa)
        else:
            food_sin, food_cos = 0.0, 0.0
        energy = rng.random()
        crowding = rng.random()

        obs_a = (s_left, s_ahead, s_right, nest_sin, nest_cos, food_sin, food_cos, carrying, energy, crowding)
        obs_b = (s_right, s_ahead, s_left, -nest_sin, nest_cos, -food_sin, food_cos, carrying, energy, crowding)
        data.append(((obs_a, rules_decide(obs_a)), (obs_b, rules_decide(obs_b))))
    return data


def init_weights():
    """Analytical start: h0/h1 gate searching turn, h2/h3 gate carrying turn."""
    w = [0.0] * 59
    for j, sign in ((0, 1.0), (1, -1.0)):
        b = j * 10
        w[b + 0] = -1.2
        w[b + 2] = 1.2
        w[b + 5] = 1.6
        w[b + 7] = 2.6 * sign
        w[b + 9] = -0.3 * sign
        w[40 + j] = 0.0
    for j, sign in ((2, 1.0), (3, -1.0)):
        b = j * 10
        w[b + 0] = -1.0
        w[b + 2] = 1.0
        w[b + 3] = 1.0
        w[b + 7] = -2.6 * sign
        w[b + 9] = 0.3 * sign
        w[40 + j] = 2.6 * sign
    w[44 + 0] = 0.9
    w[44 + 1] = 0.9
    w[44 + 2] = 0.9
    w[44 + 3] = 0.9
    w[56 + 1] = 0.7
    w[44 + 8 + 0] = 0.5
    w[44 + 8 + 1] = -0.5
    w[56 + 2] = -0.35
    return w


def fit_weights():
    train = make_dataset(1500, seed=42)
    w = init_weights()
    m = [0.0] * 59
    v = [0.0] * 59
    beta1, beta2, eps = 0.9, 0.999, 1e-8
    out_w = (2.5, 1.0, 1.0)
    rng = random.Random(7)
    batch_pairs = 75
    step = 0

    for epoch in range(1, 221):
        rng.shuffle(train)
        lr = 0.05 * (0.985 ** epoch)
        for start in range(0, len(train), batch_pairs):
            pairs_slice = train[start : start + batch_pairs]
            step += 1
            grad = [0.0] * 59
            for pair in pairs_slice:
                for obs, tgt in pair:
                    h = [0.0] * 4
                    for j in range(4):
                        s = w[40 + j]
                        b = j * 10
                        s += (
                            w[b] * obs[0] + w[b + 1] * obs[1] + w[b + 2] * obs[2]
                            + w[b + 3] * obs[3] + w[b + 4] * obs[4] + w[b + 5] * obs[5]
                            + w[b + 6] * obs[6] + w[b + 7] * obs[7] + w[b + 8] * obs[8]
                            + w[b + 9] * obs[9]
                        )
                        h[j] = math.tanh(s)
                    dh = [0.0] * 4
                    for k in range(3):
                        s = w[56 + k]
                        b = 44 + k * 4
                        s += w[b] * h[0] + w[b + 1] * h[1] + w[b + 2] * h[2] + w[b + 3] * h[3]
                        t = math.tanh(s)
                        out = t if k == 0 else 0.5 * (t + 1.0)
                        err = out - tgt[k]
                        dt = 2.0 * out_w[k] * err * (1.0 if k == 0 else 0.5) * (1.0 - t * t)
                        grad[56 + k] += dt
                        for j in range(4):
                            grad[b + j] += dt * h[j]
                            dh[j] += dt * w[b + j]
                    for j in range(4):
                        ds = dh[j] * (1.0 - h[j] * h[j])
                        grad[40 + j] += ds
                        b = j * 10
                        for i in range(10):
                            grad[b + i] += ds * obs[i]
            inv_n = 1.0 / (2 * len(pairs_slice))
            b1_corr = 1.0 - beta1 ** step
            b2_corr = 1.0 - beta2 ** step
            for idx in range(59):
                g = grad[idx] * inv_n
                m[idx] = beta1 * m[idx] + (1.0 - beta1) * g
                v[idx] = beta2 * v[idx] + (1.0 - beta2) * g * g
                mh = m[idx] / b1_corr
                vh = v[idx] / b2_corr
                w[idx] = clamp(w[idx] - lr * mh / (math.sqrt(vh) + eps), -4.0, 4.0)

    # Round to 4 decimals for compact, reproducible constants in core/brain.blood.
    return [round(clamp(v, -4.0, 4.0), 4) for v in w]


def measure_tanh_error():
    max_err = 0.0
    worst_x = 0.0
    for i in range(100001):
        x = f32(-10.0 + 20.0 * i / 100000)
        err = abs(fast_tanh_f32(x) - math.tanh(x))
        if err > max_err:
            max_err = err
            worst_x = x
    for i in range(20001):
        x = f32(4.9 + 0.2 * i / 20000)
        err = abs(fast_tanh_f32(x) - math.tanh(x))
        if err > max_err:
            max_err = err
            worst_x = x
    return max_err, worst_x


def main():
    max_err, worst_x = measure_tanh_error()
    print(f"fast_tanh max error: {max_err:.8f} ({max_err:.4e}) at x={worst_x:.6f}")

    w = fit_weights()
    val = [item for pair in make_dataset(2000, seed=123) for item in pair]

    mae = [0.0, 0.0, 0.0]
    mse = [0.0, 0.0, 0.0]
    sign_ok = 0
    sign_tot = 0
    for obs, tgt in val:
        out = net_decide_f32(w, obs)
        for k in range(3):
            d = abs(out[k] - tgt[k])
            mae[k] += d
            mse[k] += d * d
        if abs(tgt[0]) > 0.1:
            sign_tot += 1
            if (out[0] > 0.0) == (tgt[0] > 0.0):
                sign_ok += 1

    print(f"\nValidation ({len(val)} states, exact f32 fast_tanh + rounded weights):")
    for k, name in enumerate(("turn", "speed", "scent")):
        print(f"  {name:5s}: MAE={mae[k]/len(val):.5f}, RMSE={math.sqrt(mse[k]/len(val)):.5f}")
    print(f"  turn sign agreement (|turn| > 0.1): {sign_ok}/{sign_tot} ({100.0 * sign_ok / sign_tot:.2f}%)")

    cases = [
        ("search food scent right",         (0.1, 0.2, 0.8, 0.0, 1.0, 0.0, 0.0, 0.0, 0.8, 0.0)),
        ("search food scent left",          (0.8, 0.2, 0.1, 0.0, 1.0, 0.0, 0.0, 0.0, 0.8, 0.0)),
        ("search visible food right",       (0.0, 0.0, 0.0, 0.0, 1.0, 0.7, 0.7, 0.0, 0.8, 0.0)),
        ("search visible food left",        (0.0, 0.0, 0.0, 0.0, 1.0,-0.7, 0.7, 0.0, 0.8, 0.0)),
        ("search vis food overrides scent", (0.9, 0.1, 0.0, 0.0, 1.0, 0.8, 0.6, 0.0, 0.8, 0.0)),
        ("carry nest right no scent",       (0.0, 0.0, 0.0, 0.8, 0.6, 0.0, 0.0, 1.0, 0.8, 0.0)),
        ("carry nest left no scent",        (0.0, 0.0, 0.0,-0.8, 0.6, 0.0, 0.0, 1.0, 0.8, 0.0)),
        ("carry home scent right",          (0.1, 0.2, 0.9, 0.0, 1.0, 0.0, 0.0, 1.0, 0.8, 0.0)),
        ("carry home scent left",           (0.9, 0.2, 0.1, 0.0, 1.0, 0.0, 0.0, 1.0, 0.8, 0.0)),
        ("carry ignores vis food",          (0.0, 0.0, 0.0,-0.8, 0.6, 0.9, 0.4, 1.0, 0.8, 0.0)),
    ]
    print("\nCanonical cases:")
    for label, obs in cases:
        r = rules_decide(obs)
        n = net_decide_f32(w, obs)
        print(f"  {label:32s}: rules=({r[0]:+.3f}, {r[1]:.3f}, {r[2]:.3f}) net=({n[0]:+.3f}, {n[1]:.3f}, {n[2]:.3f})")

    print("\nconst FOUNDER_WEIGHTS: [f32; 59] = [")
    # W1: 4 rows of 10
    for j in range(4):
        row = ", ".join(f"{w[j*10 + i]: .4f}".strip() for i in range(10))
        print(f"    // hidden {j} weights (genes {8 + j*10}..{8 + j*10 + 9})")
        print(f"    {row},")
    # b1: 4
    print("    // hidden biases (genes 48..51)")
    print("    " + ", ".join(f"{w[40 + j]:.4f}" for j in range(4)) + ",")
    # W2: 3 rows of 4
    for k in range(3):
        row = ", ".join(f"{w[44 + k*4 + j]:.4f}" for j in range(4))
        print(f"    // output {k} weights (genes {52 + k*4}..{52 + k*4 + 3})")
        print(f"    {row},")
    # b2: 3
    print("    // output biases (genes 64..66)")
    print("    " + ", ".join(f"{w[56 + k]:.4f}" for k in range(3)) + ",")
    print("]")


if __name__ == "__main__":
    main()
