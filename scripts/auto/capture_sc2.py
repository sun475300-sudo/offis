"""Run only the approved SC2 movement module on synthetic coordinates. No game client."""
import base64
import hashlib
import json
import os
import subprocess
import sys
from math import cos, sin, tau
from pathlib import Path
from types import ModuleType, SimpleNamespace as Pos

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from web_capture import FPS, FRAMES, approved, encoder, offline_page, run

# sun475300-sudo/sc2-swarm-bot @ e303257543facaa1bfcc5fb207b8ec62928785d0
MODULE = '965590fe769b451f11c5c46eea327d643e1116449a990fda65b75d832f8f82fb'
MONITOR = 'db28427476353ea18f45f8908a9377e3c52a7bb0a1e61ccb0a120b41fb446da5'
REFERENCE = '1e24675276f80d09d65bd21ca204f5cdb464b7645703714de9279f4bcd087df6'
SCALE = 9
STEPS = 480


def units(x, y):
    offsets = [(0, 0), (0, 51), (0, -50), (46, 27), (48, -28), (-50, 32),
               (-47, -23), (-98, -2), (-89, 60), (-83, -61), (95, 1)]
    return [Pos(tag=i, x=(x + dx) / SCALE, y=(y + dy) / SCALE)
            for i, (dx, dy) in enumerate(offsets)]


def simulate(source):
    module = ModuleType('movement')
    # Execute exactly the verified bytes. Never import arbitrary files from --source.
    data = approved(source / 'boids_swarm_control.py', MODULE)
    os.environ['OPENBLAS_NUM_THREADS'] = '1'
    exec(compile(data, 'boids_swarm_control.py', 'exec'), vars(module))
    controller = module.BoidsSwarmController(
        separation_weight=1.57, alignment_weight=.07, cohesion_weight=.07,
        separation_radius=5.2, neighbor_radius=10)
    groups = [units(196, 405), units(1084, 258)]
    digest = hashlib.sha256()
    frames = []
    for n in range(STEPS):
        angle = n / STEPS * tau * .95
        tx = 640 - 388 * cos(angle + .75)
        ty = 328 + 108 * sin(2 * angle + 1.13)
        output = []
        for batch, (x, y) in zip(groups, [(tx, ty), (1280 - tx, 656 - ty)]):
            goal = Pos(x=x / SCALE, y=y / SCALE)
            # Compute velocities from one snapshot, then advance all positions.
            updates = [controller.calculate_swarm_velocity(unit, batch, target=goal) for unit in batch]
            coords = []
            for unit, (vx, vy) in zip(batch, updates):
                unit.x += vx
                unit.y += vy
                coords.append([unit.x * SCALE, unit.y * SCALE])
            output.append({'target': [x, y], 'points': coords})
        frames.append(output)
        digest.update(json.dumps(output, allow_nan=False).encode())
    if digest.hexdigest() != REFERENCE:
        raise RuntimeError('Unexpected movement test result')
    return frames


def capture(source, output):
    monitor = approved(HERE / 'web_monitor.html', MONITOR)
    frames = simulate(source)
    command = encoder(output, '-framerate', str(FPS), '-f', 'image2pipe', '-c:v', 'mjpeg',
                      '-i', 'pipe:0', '-vf', 'scale=in_range=full:out_range=limited')
    with offline_page({}) as p:
        p.set_content(monitor.decode())
        with subprocess.Popen(command, stdin=subprocess.PIPE) as process:
            for frame in frames[:FRAMES]:
                image = p.evaluate("""frame => {
                    monitor(frame);
                    return document.querySelector('canvas').toDataURL('image/jpeg', 0.94).split(',')[1];
                }""", frame)
                process.stdin.write(base64.b64decode(image, validate=True))
        if process.returncode:
            raise RuntimeError('Movement recording failed')
    return {'scene': 'sc2', 'capture': 'movement module', 'inputs': 'synthetic',
            'gameClient': False, 'steps': STEPS, 'output_sha256': REFERENCE}


if __name__ == '__main__':
    run(capture)
