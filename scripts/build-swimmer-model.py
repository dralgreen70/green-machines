"""Build src/lib/race/render3d/swimmerModel.ts from the MakeHuman base mesh.

MakeHuman's assets (base mesh, targets, rig weights) are CC0:
https://github.com/makehumancommunity/makehuman (LICENSE.ASSETS.md)

  python3 scripts/build-swimmer-model.py /path/to/makehuman/makehuman/data

Produces one neutral, athletic body in a compression suit and swim cap, laid
out in the renderer's rest pose, plus simplified people for the stands.
"""
import base64, json, sys
from pathlib import Path
import numpy as np
from scipy.sparse import coo_matrix, diags

DATA = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "src/lib/race/render3d/swimmerModel.ts"

# ---------- mesh ----------
verts, groups, group = [], {}, None
for line in open(DATA / "3dobjs/base.obj"):
    p = line.split()
    if not p: continue
    if p[0] == "v": verts.append([float(c) for c in p[1:4]])
    elif p[0] == "g": group = p[1]
    elif p[0] == "f": groups.setdefault(group, []).append([int(c.split("/")[0]) - 1 for c in p[1:]])
V = np.array(verts)

def add(name, weight):
    global V
    path = DATA / "targets" / name
    if not path.exists(): raise SystemExit(f"missing {path}")
    for line in open(path):
        if line.startswith("#") or not line.strip(): continue
        i, x, y, z = line.split()
        V[int(i)] += weight * np.array([float(x), float(y), float(z)])

GENDER = {"female": 0.35, "male": 0.65}
AGE = {"child": 0.3, "young": 0.7}
MUSCLE = {"averagemuscle": 0.65, "maxmuscle": 0.35}
WEIGHT = {"averageweight": 0.7, "minweight": 0.3}
for g, gw in GENDER.items():
    for a, aw in AGE.items():
        for e in ("african", "asian", "caucasian"):
            add(f"macrodetails/{e}-{g}-{a}.target", gw * aw / 3)
        for m, mw in MUSCLE.items():
            for w, ww in WEIGHT.items():
                add(f"macrodetails/universal-{g}-{a}-{m}-{w}.target", gw * aw * mw * ww)

rig = json.load(open(DATA / "rigs/default.mhskel"))
weights = json.load(open(DATA / "rigs/default_weights.mhw"))["weights"]
raw_joint = lambda key: V[rig["joints"][key]].mean(0)
def bone_head(b): return raw_joint(rig["bones"][b]["head"])
def bone_tail(b): return raw_joint(rig["bones"][b]["tail"])

# ---------- to pool space: x to the crown, y out of the back, z to the right ----------
conv = lambda p: np.stack([p[..., 1], -p[..., 2], -p[..., 0]], -1)
HIP = conv(bone_head("upperleg01.R"))
ANKLE = conv(bone_head("foot.R")); KNEE = conv(bone_head("lowerleg01.R"))
THIGH_L, SHIN_L, UPPER_L, FORE_L, TORSO = 0.412, 0.402, 0.28, 0.25, 0.46
scale = (THIGH_L + SHIN_L) / (np.linalg.norm(KNEE - HIP) + np.linalg.norm(ANKLE - KNEE))
origin = np.array([HIP[0], HIP[1], 0])
to = lambda p: (conv(p) - origin) * scale
P = to(V)
J = {b: to(bone_head(b)) for b in rig["bones"]}
T = {b: to(bone_tail(b)) for b in rig["bones"]}

NAMES = ["pelvis", "spine", "chest", "neck", "head",
         "clavR", "armR", "foreR", "twistR", "handR",
         "clavL", "armL", "foreL", "twistL", "handL",
         "thighR", "shinR", "footR", "thighL", "shinL", "footL"]
def owner(b):
    base, side = (b[:-2], b[-1]) if b[-2:] in (".L", ".R") else (b, "")
    if base in ("root", "pelvis"): return "pelvis"
    if base in ("spine05", "spine04", "spine03"): return "spine"
    if base in ("spine02", "spine01", "breast"): return "chest"
    if base.startswith("neck"): return "neck"
    if base in ("clavicle", "shoulder01"): return "clav" + side
    if base.startswith("upperarm"): return "arm" + side
    if base == "lowerarm01": return "fore" + side
    if base == "lowerarm02": return "twist" + side
    if base == "wrist" or base.startswith(("metacarpal", "finger")): return "hand" + side
    if base.startswith("upperleg"): return "thigh" + side
    if base.startswith("lowerleg"): return "shin" + side
    if base == "foot" or base.startswith("toe"): return "foot" + side
    return "head"
W = np.zeros((len(P), len(NAMES)))
for b, pairs in weights.items():
    k = NAMES.index(owner(b))
    for i, w in pairs: W[int(i), k] += w
W /= np.maximum(W.sum(1, keepdims=True), 1e-9)

# ---------- pose into the rest layout ----------
unit = lambda a: a / np.linalg.norm(a)
def swing(a, b):
    a, b = unit(a), unit(b); v = np.cross(a, b); c = a @ b
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)
def spin(axis, angle):
    a = unit(axis); K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(angle) * K + (1 - np.cos(angle)) * K @ K
stretch = lambda d, k: np.eye(3) + (k - 1) * np.outer(unit(d), unit(d))
shoulder = {s: J[f"upperarm01.{s}"] for s in "RL"}
k_torso = TORSO / shoulder["R"][0]
S = np.diag([k_torso, 1, 1])
neck0 = J["neck01"]; neck_shift = S @ neck0 - neck0
M = {}  # bone -> (A, from, to): p' = A (p - from) + to
for n in ("pelvis", "spine", "chest", "clavR", "clavL"): M[n] = (S, np.zeros(3), np.zeros(3))
for n in ("neck", "head"): M[n] = (np.eye(3), neck0, neck0 + neck_shift)
joint = {"spine": S @ J["spine04"], "chest": S @ J["spine02"], "neck": neck0 + neck_shift, "head": J["head"] + neck_shift}
for s, sg in (("R", 1.0), ("L", -1.0)):
    out = np.array([0, 0, sg])
    a, e, w = shoulder[s], J[f"lowerarm01.{s}"], J[f"wrist.{s}"]
    A = S @ a; E = A + out * UPPER_L; Wr = E + out * FORE_L
    up, fo = e - a, w - e
    R1 = swing(up, out); R2 = swing(R1 @ fo, out) @ R1
    # Palm: turn the hand until it faces the front of the body.
    f2, f5, f3 = (R2 @ (J[f"finger{n}-1.{s}"] - w) for n in (2, 5, 3))
    normal = unit(np.cross(f2, f5)) * sg
    if normal[1] > 0: normal = -normal
    ang = np.arctan2(np.cross(normal, [0, -1, 0]) @ out, normal @ [0, -1, 0])
    M["arm" + s] = (stretch(out, UPPER_L / np.linalg.norm(up)) @ R1, a, A)
    M["fore" + s] = (stretch(out, FORE_L / np.linalg.norm(fo)) @ spin(out, ang * 0.25) @ R2, e, E)
    M["twist" + s] = (stretch(out, FORE_L / np.linalg.norm(fo)) @ spin(out, ang * 0.7) @ R2, e, E)
    hand = spin(out, ang) @ R2
    M["hand" + s] = (swing(unit(hand @ (J[f"finger3-1.{s}"] - w)), out) @ hand, w, Wr)
    h, kn, an = J[f"upperleg01.{s}"], J[f"lowerleg01.{s}"], J[f"foot.{s}"]
    d1, d2 = unit(kn - h), unit(an - kn)
    H = h * [1, 1, 1]; H[0] = 0; H[1] = 0
    # Straighten the knee so the leg is one line in the rest pose.
    d = unit(an - h); Kn = H + d * THIGH_L; An = Kn + d * SHIN_L
    M["thigh" + s] = (stretch(d, THIGH_L / np.linalg.norm(kn - h)) @ swing(d1, d), h, H)
    M["shin" + s] = (stretch(d, SHIN_L / np.linalg.norm(an - kn)) @ swing(d2, d), kn, Kn)
    toe = J[f"toe2-2.{s}"] - an
    M["foot" + s] = (swing(toe, unit(d + np.array([0, -0.2, 0]))), an, An)
    for n, p in (("clav", S @ J[f"clavicle.{s}"]), ("arm", A), ("fore", E), ("twist", E), ("hand", Wr), ("thigh", H), ("shin", Kn), ("foot", An)):
        joint[n + s] = p

# Close the fingers: rotate each finger toward the middle one before posing.
for s in "RL":
    w = J[f"wrist.{s}"]; mid = unit(T[f"finger3-3.{s}"] - J[f"finger3-1.{s}"])
    for f in range(2, 6):
        base = J[f"finger{f}-1.{s}"]; tip = T[f"finger{f}-3.{s}"]
        R = swing(tip - base, unit(0.2 * unit(tip - base) + 0.8 * mid))
        fw = np.zeros(len(P))
        for n in (1, 2, 3):
            for i, x in weights[f"finger{f}-{n}.{s}"]: fw[int(i)] += x
        fw = np.clip(fw, 0, 1)[:, None]
        P = P * (1 - fw) + ((P - base) @ R.T + base) * fw

def posed(M):
    Q = np.zeros_like(P)
    for k, n in enumerate(NAMES):
        A, f, t = M[n]
        Q += W[:, k:k + 1] * ((P - f) @ A.T + t)
    return Q
Q = posed(M)

# ---------- keep only the skin ----------
quads = np.array(groups["body"])
used = np.unique(quads); remap = -np.ones(len(P), int); remap[used] = np.arange(len(used))
Q0, W0 = Q[used], W[used]
F = remap[quads]
# Drop the lining of the mouth and other hidden pockets: keep the biggest shell.
n = len(Q0)
edges = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 3]], F[:, [3, 0]]])
A = coo_matrix((np.ones(len(edges)), (edges[:, 0], edges[:, 1])), shape=(n, n)); A = ((A + A.T) > 0).astype(float).tocsr()
from scipy.sparse.csgraph import connected_components
print("shells", np.bincount(connected_components(A)[1]))
L = diags(1 / np.asarray(A.sum(1)).ravel()) @ A
ss = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))

def normals(Q):
    N = np.zeros_like(Q)
    c = np.cross(Q[F[:, 2]] - Q[F[:, 0]], Q[F[:, 3]] - Q[F[:, 1]])
    for k in range(4): np.add.at(N, F[:, k], c)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)

x, y, z = Q0.T; az = abs(z)
arm = W0[:, [NAMES.index(m + s) for m in ("arm", "fore", "twist", "hand") for s in "RL"]].sum(1)
# Compression suit: fabric bridges every hollow and flattens every bump.
suit = ss(-0.37, -0.33, x) * (1 - ss(0.40, 0.46, x)) * (1 - ss(0.2, 0.6, arm))
Qs = Q0.copy()
for it in range(60):
    keep = suit[:, None] * 0.75
    lo = L @ Qs; Qs = Qs * (1 - keep) + lo * keep
    if it % 2: hi = L @ Qs; Qs += -0.55 * keep * (hi - Qs)
# The chest gets pressed flat, as race suits do.
chest = suit * ss(0.10, 0.22, x) * ss(0.01, -0.02, y)
for it in range(700): Qs = Qs * (1 - chest[:, None] * 0.8) + (L @ Qs) * chest[:, None] * 0.8
Qs += normals(Qs) * (0.003 * suit + 0.006 * chest)[:, None]
# Silicone cap: smooth over the ears and scalp, with a little hair under it.
eyes = [to(V[np.unique(groups[f"helper-{s}-eye"])]).mean(0) + neck_shift for s in "rl"]
eye = np.array([(eyes[0][0] + eyes[1][0]) / 2, (eyes[0][1] + eyes[1][1]) / 2, abs(eyes[0][2])])
head = W0[:, NAMES.index("head")]
line = (x - (eye[0] + 0.045)) + (y - (eye[1] + 0.0)) * 0.62
cap = head * ss(-0.004, 0.012, line)
for it in range(45):
    Qs = Qs * (1 - cap[:, None] * 0.8) + (L @ Qs) * cap[:, None] * 0.8
Qs += normals(Qs) * (cap * (0.0085 + 0.009 * ss(0.02, 0.12, y - eye[1])))[:, None]

# ---------- goggles: two lenses, gaskets, nose bridge ----------
parts_v, parts_f, parts_r = [Qs], [np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]])], [np.zeros(n)]
def attach(v, f, region):
    parts_f.append(f + sum(len(p) for p in parts_v)); parts_v.append(v); parts_r.append(np.full(len(v), region))
def dome(c, rx, rz, depth, tilt, region, rings=6, seg=20, rim=0.0):
    v, f = [], []
    for r in range(rings + 1):
        t = r / rings
        for k in range(seg):
            a = 2 * np.pi * k / seg
            v.append([np.cos(a) * rx * np.sin(t * np.pi / 2), -depth * np.cos(t * np.pi / 2), np.sin(a) * rz * np.sin(t * np.pi / 2)])
    v = np.array(v) @ spin([1, 0, 0], tilt).T + c
    for r in range(rings):
        for k in range(seg):
            a, b = r * seg + k, r * seg + (k + 1) % seg
            f += [[a, b, a + seg], [b, b + seg, a + seg]]
    f = np.array(f)
    mid = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]).sum(0)
    if mid[1] > 0: f = f[:, ::-1]
    attach(v, f, region)
front = Qs[(head > 0.9) & (abs(x - eye[0]) < 0.012) & (abs(az - eye[2]) < 0.02)][:, 1].min()
for sg in (1, -1):
    c = np.array([eye[0] - 0.001, front + 0.010, sg * (eye[2] + 0.0015)])
    tilt = sg * 0.36
    dome(c, 0.0205, 0.0285, 0.0150, tilt, 4)
    dome(c + [0, -0.0035, 0], 0.0168, 0.0246, 0.0155, tilt, 3)
bridge = np.array([[eye[0] + 0.002, front + 0.0005, zz] for zz in np.linspace(-0.012, 0.012, 7)])
tube, tf = [], []
for i, c in enumerate(bridge):
    c = c + [0, -0.004 * np.cos(c[2] / 0.012 * 1.4), 0]
    for k in range(6): tube.append(c + 0.0026 * np.array([np.cos(k * np.pi / 3), np.sin(k * np.pi / 3), 0]))
for i in range(6):
    for k in range(6):
        a, b = i * 6 + k, i * 6 + (k + 1) % 6; tf += [[a, b, a + 6], [b, b + 6, a + 6]]
attach(np.array(tube), np.array(tf), 4)

body = np.concatenate(parts_v); tri = np.concatenate(parts_f); region = np.concatenate(parts_r)
Wx = np.zeros((len(body), len(NAMES))); Wx[:n] = W0; Wx[n:, NAMES.index("head")] = 1
top = np.argsort(-Wx, 1)[:, :4]; tw = np.take_along_axis(Wx, top, 1); tw /= tw.sum(1, keepdims=True)
q = np.floor(tw * 255).astype(int); q[:, 0] += 255 - q.sum(1)
print("verts", len(body), "tris", len(tri), "bounds", body.min(0), body.max(0))

# ---------- spectators ----------
import fast_simplification
def person(moves, count):
    B = {k: v for k, v in M.items()}
    Mx = {n: [A.copy(), f.copy(), t.copy()] for n, (A, f, t) in B.items()}
    at = dict(joint)
    for bones, pivot, R in moves:
        pv = at[pivot]
        for b in bones:
            Mx[b] = [R @ Mx[b][0], Mx[b][1], R @ (Mx[b][2] - pv) + pv]
            at[b] = R @ (at[b] - pv) + pv
    q2 = posed(Mx)[used]
    q2 = q2 + normals(q2) * (0.022 * (1 - head) * (1 - ss(0.5, 1, W0[:, NAMES.index("handR")] + W0[:, NAMES.index("handL")])))[:, None]
    t2 = np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]])
    vs, fs = fast_simplification.simplify(q2.astype(np.float32), t2.astype(np.int32), target_count=count, agg=5)
    from scipy.spatial import cKDTree
    near = cKDTree(q2).query(vs)[1]
    leg = W0[:, [NAMES.index(m + s) for m in ("thigh", "shin") for s in "RL"]].sum(1) + 0.6 * W0[:, 0]
    foot = W0[:, [NAMES.index("footR"), NAMES.index("footL")]].sum(1)
    skin = W0[:, [NAMES.index(m + s) for m in ("fore", "twist", "hand") for s in "RL"]].sum(1) + head + W0[:, NAMES.index("neck")] * 0.7
    kind = np.where(foot > 0.5, 1, np.where(skin > 0.5, 2, np.where(leg > 0.5, 1, 0)))
    kind[(head > 0.5) & (line > -0.035)] = 3
    # Standing up: x along the body becomes height.
    up = np.stack([-vs[:, 1], vs[:, 0], vs[:, 2]], -1)
    print("person", len(vs), len(fs), up.min(0), up.max(0))
    return up, fs, kind[near]
arms = lambda s: [n + s for n in ("arm", "fore", "twist", "hand")]
legs = lambda s: [n + s for n in ("thigh", "shin", "foot")]
Z = [0, 0, 1]; X = [1, 0, 0]
def sit(arm_down, elbow):
    m = []
    for s, sg in (("R", 1), ("L", -1)):
        m += [(legs(s), "thigh" + s, spin(Z, 1.45)), ([f"shin{s}", f"foot{s}"], "shin" + s, spin(Z, -1.4)), ([f"foot{s}"], "foot" + s, spin(Z, 1.2))]
        m += [(arms(s), "arm" + s, spin(Z, 0.5) @ spin([0, 1, 0], -sg * arm_down)), ([f"fore{s}", f"twist{s}", f"hand{s}"], "fore" + s, spin(Z, elbow))]
    return m
def stand():
    m = []
    for s, sg in (("R", 1), ("L", -1)):
        m += [([f"foot{s}"], "foot" + s, spin(Z, 1.25)), (arms(s), "arm" + s, spin([0, 1, 0], -sg * 1.35)), ([f"fore{s}", f"twist{s}", f"hand{s}"], "fore" + s, spin(Z, 0.35))]
    return m
def cheer():
    m = []
    for s, sg in (("R", 1), ("L", -1)):
        m += [([f"foot{s}"], "foot" + s, spin(Z, 1.25)), (arms(s), "arm" + s, spin([0, 1, 0], sg * 1.0)), ([f"fore{s}", f"twist{s}", f"hand{s}"], "fore" + s, spin([0, 1, 0], sg * 0.35))]
    return m
people = {"sit": person(sit(1.25, 0.9), 420), "cheer": person(cheer(), 420), "stand": person(stand(), 5000)}

# ---------- write ----------
b64 = lambda a: base64.b64encode(a.tobytes()).decode()
def pack(p): return b64(np.round(p * 20000).astype("<i2"))
j = {k: [round(float(c), 5) for c in v] for k, v in joint.items()}
mouth = np.mean([T["oris01"], T["oris05"]], 0) + neck_shift
lines = [
    "// Generated by scripts/build-swimmer-model.py from MakeHuman base assets (CC0).",
    "// Do not edit by hand.",
    f"export const BONE_NAMES = {json.dumps(NAMES)} as const;",
    f"export const JOINTS: Record<string, readonly [number, number, number]> = {json.dumps(j)};",
    f"export const EYE = {json.dumps([round(float(c), 5) for c in [eye[0], front, eye[2]]])} as const;",
    f"export const BROW = {json.dumps([round(float(eye[0] + 0.045), 5), round(float(eye[1]), 5)])} as const;",
    f"export const MOUTH = {json.dumps([round(float(mouth[0]), 5), round(float(mouth[1]), 5)])} as const;",
    "/** Little-endian, base64: positions int16 / 20000, indices uint16, the rest uint8. */",
    f"export const BODY = {{ position: '{pack(body)}', index: '{b64(tri.astype('<u2'))}', bone: '{b64(top.astype('u1'))}', weight: '{b64(q.astype('u1'))}', region: '{b64(region.astype('u1'))}' }};",
]
for name, (p, f, k) in people.items():
    lines.append(f"export const {name.upper()} = {{ position: '{pack(p)}', index: '{b64(f.astype('<u2'))}', region: '{b64(k.astype('u1'))}' }};")
OUT.write_text("\n".join(lines) + "\n")
print(OUT.stat().st_size, j, eye, front)
