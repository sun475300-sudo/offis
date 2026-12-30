"""Record only the 3D canvas of the public Seoul civil delivery demonstration."""
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import expect

sys.path.insert(0, str(Path(__file__).resolve().parent))
from web_capture import ORIGIN, FPS, FRAMES, approved, encoder, offline_page, probe, run

# sun475300-sudo/swarm-drone-atc @ d58db7c2c67a97d8efbcb64e3e811030e60ab6a1
PINS = {
    'docs/simulator.html': '7445c677058ecd378b3e4310298cda8b095b9cc8d98b239906a0480bd6ed1e61',
    'docs/vendor/three/three.module.js': 'ec3ddc3897ec75288b5502057456c471c2eb7d6e7cf36140d0a5224e94a1984b',
    'docs/vendor/three/addons/controls/OrbitControls.js':
        'f260591ef315aa04888152e7f121865214e33fb54727145cf4e4445058db1297',
}


def capture(source, output):
    files = {k: approved(source / k, digest) for k, digest in PINS.items()}
    raw = output.parent / 'seoul.webm'
    with offline_page(files, downloads=True) as page:
        page.goto(ORIGIN + 'docs/simulator.html')
        page.locator('#canvas-container canvas').wait_for()
        page.locator('#scenario-select').select_option('urban_delivery')
        page.evaluate("""() => {
            for (const name of ['conflict','cpa-marker','advisory','dni','prox','trail','atc']) {
                const el = document.querySelector('#tg-'+name);
                if (el.checked) el.click();
            }
            document.querySelector('#tg-sun-cycle').click();
            for (const [id,value] of [['sun-hour',21],['speed-slider',5]]) {
                const el = document.getElementById(id);
                el.value=value;
                el.dispatchEvent(new Event('input',{bubbles:true}));
            }
            document.querySelector('#btn-start').click();
        }""")
        page.keyboard.press('4')
        page.mouse.move(640, 360)
        page.mouse.wheel(0, -1860)
        page.mouse.move(0, 0)
        page.wait_for_timeout(6000)
        scenario = page.locator('#scenario-select')
        expect(scenario).to_have_value('urban_delivery')
        # In-app MediaRecorder captures only renderer.domElement, never the dashboard.
        record = page.locator('#btn-rec-toggle')
        record.dispatch_event('click')
        expect(page.locator('#rec-indicator')).to_have_class('rec-active')
        # End the recording by render progress as well as elapsed time. Software
        # WebGL under CPU contention can otherwise yield a nearly static capture.
        page.evaluate("""() => new Promise(resolve => {
            const start=performance.now();
            let ticks=0;
            const sample=now => {
                ticks++;
                if (now-start >= 70000 || (ticks >= 72 && now-start >= 16000)) {
                    resolve();
                } else {
                    requestAnimationFrame(sample);
                }
            };
            requestAnimationFrame(sample);
        })""")
        expect(scenario).to_have_value('urban_delivery')
        with page.expect_download(timeout=45000) as download:
            record.dispatch_event('click')
        download.value.save_as(raw)

    stream, = probe(raw, count=True)
    count = int(stream['nb_read_packets'])
    if stream['codec_type'] != 'video' or count < 20:
        raise RuntimeError(f'Insufficient 3D canvas frames ({count})')
    # Spread the real variable-rate samples uniformly, repeating frames only as needed.
    filters = (f'settb=AVTB,setpts=N*{FRAMES}/{FPS}/{count}/TB,fps={FPS}:round=near,'
               'tpad=stop_mode=clone:stop_duration=1,scale=in_range=auto:out_range=limited,format=yuv420p')
    subprocess.run(encoder(output, '-i', raw, '-vf', filters), check=True)
    return {'scene': 'urban_delivery', 'capture': '3D canvas', 'captured': count, 'simulationSpeed': 5}


if __name__ == '__main__':
    run(capture)
