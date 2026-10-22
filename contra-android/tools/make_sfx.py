# Synthesizes NES-style sound effects as small WAV files for SoundPool.
import math, random, struct, wave, sys, os
SR = 22050
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
random.seed(7)

def write(name, samples, vol=0.5):
    with wave.open(os.path.join(OUT, name + '.wav'), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, s * vol)) * 32767)) for s in samples))

def sweep(f0, f1, dur, wave_='square', duty=0.5):
    n = int(SR * dur); ph = 0; out = []
    for i in range(n):
        t = i / n; f = f0 * (f1 / f0) ** t; ph += f / SR
        x = ph % 1.0
        s = (1 if x < duty else -1) if wave_ != 'tri' else (4 * abs(x - 0.5) - 1)
        out.append(s * (1 - t) ** 0.6)
    return out

def tone(f, dur, wave_='square', duty=0.5, decay=1.5):
    n = int(SR * dur); out = []
    for i in range(n):
        x = (i * f / SR) % 1.0; t = i / n
        s = (1 if x < duty else -1) if wave_ != 'tri' else (4 * abs(x - 0.5) - 1)
        out.append(s * (1 - t) ** decay)
    return out

def noise(dur, lp=0.3, hp=0.0, decay=1.2, step=1):
    n = int(SR * dur); out = []; y = 0; prev = 0; v = 0
    for i in range(n):
        if i % step == 0: v = random.uniform(-1, 1)
        y += lp * (v - y)
        h = y - prev * hp; prev = y
        out.append(h * (1 - i / n) ** decay)
    return out

def mix(*parts):
    n = max(len(p) for p in parts); return [sum(p[i] if i < len(p) else 0 for p in parts) for i in range(n)]

def seq(notes, d, wave_='tri'):
    out = []
    for f in notes: out += tone(f, d, wave_, decay=0.4)
    return out

def thump(f0, dur):
    n = int(SR * dur); ph = 0; out = []
    for i in range(n):
        t = i / n; f = f0 * (1 + 3 * (1 - t) ** 6); ph += f / SR; out.append(math.sin(2 * math.pi * ph) * (1 - t) ** 1.5)
    return out

N = lambda s: 440 * 2 ** ((s - 69) / 12)
write('shot', sweep(1500, 260, 0.05), 0.35)
write('spread', sweep(900, 140, 0.07), 0.35)
write('laser', sweep(2600, 700, 0.14), 0.3)
write('tink', tone(2400, 0.03, duty=0.25), 0.25)
write('hit', tone(700, 0.045, duty=0.25), 0.3)
write('enemyshot', tone(1100, 0.035, duty=0.25), 0.25)
write('explode', mix(noise(0.32, lp=0.35, step=2), thump(70, 0.28)), 0.55)
write('big', mix(noise(0.65, lp=0.25, step=3, decay=1.0), thump(45, 0.5)), 0.6)
write('splash', noise(0.16, lp=0.9, hp=0.9, decay=1.0), 0.35)
write('pickup', seq([N(72), N(76), N(79), N(84), N(88)], 0.055), 0.45)
write('death', seq([N(67), N(64), N(60), N(55), N(48)], 0.085), 0.5)
write('konami', seq([N(72), N(79), N(84), N(91)], 0.075), 0.45)
write('pause', tone(1600, 0.07, duty=0.25) + tone(1200, 0.07, duty=0.25), 0.3)
print('ok')
