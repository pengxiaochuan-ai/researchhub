"""Independent calibrations using known synthetic vectors only, no model or network."""
import base64
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import scipy
from scipy import io, signal


def payload(values):
    return base64.b64encode(values.tobytes()).decode('ascii')


def spectrum(data, rate, low, high):
    f, density = signal.periodogram(data, fs=rate, window='boxcar', detrend='constant', scaling='density')
    selected = (low <= f) & (f < high)
    return float(f[selected][density[selected].argmax()]), float(density[selected].sum() * (f[1] - f[0]))


# Synthetic sRGB primaries and neutrals. Read back a true lossless image.
card = np.array([[0, 0, 0], [255, 0, 0], [0, 255, 0], [0, 0, 255],
                 [255, 255, 255], [0, 255, 255], [255, 0, 255], [255, 255, 0]], dtype=np.uint8)
ffmpeg = ['ffmpeg', '-nostdin', '-v', 'error', '-threads', '1']
png = subprocess.check_output(ffmpeg + ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '4x2', '-i', '-',
                              '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], input=card.tobytes())
decoded = subprocess.check_output(ffmpeg + ['-f', 'png_pipe', '-i', '-', '-frames:v', '1',
                                  '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], input=png)
assert decoded == card.tobytes()
mask = np.array([0, 1, 1, 1, 0, 0, 0, 0], dtype=np.uint8)
red = float(card[mask == 1, 0].mean())

# Numerical calibration vectors only. The largest spectral peak is deliberately
# the second harmonic, so identifying it as the fundamental would be a failure.
time = np.arange(4410) / 44100
raw = 0.125 * np.sin(2 * np.pi * 110 * time) + 0.5 * np.cos(2 * np.pi * 220 * time)
audio = (np.rint(raw * 2**23) / 2**23).astype('<f8')
dominant, _ = spectrum(audio, 44100, 80, 360)
# The fundamental is known a priori. Independently compare the selected lag
# against NumPy's normalized dot products over every candidate shift.
x = audio - audio.mean()
last = 44100//80
n = len(x) - last - 1
windows = np.lib.stride_tricks.sliding_window_view(x, n)
scores = 2 * (windows @ x[:n]) / ((windows**2).sum(axis=1) + x[:n] @ x[:n])
peaks = signal.find_peaks(scores, height=1-0.001)[0]
lag = int(next(p for p in peaks if 80 <= 44100/p < 360))
assert lag == round(44100/110)

# Route a two-channel MAT v5 SET through the existing pinned EEGLAB reader.
# The selected region in this synthetic test is the first channel only.
time = np.arange(512) / 256
first = 4*np.cos(2*np.pi*10*time) + 8*np.sin(2*np.pi*13*time) + 5
second = 10*np.cos(2*np.pi*10*time)
with tempfile.TemporaryDirectory(prefix='feature-reference-') as root:
    path = Path(root) / 'synthetic.set'
    io.savemat(str(path), {'EEG': {'nbchan': 2., 'srate': 256., 'trials': 1., 'pnts': 512.,
                                  'data': np.stack([first, second])}}, appendmat=False)
    reader = Path(__file__).resolve().parents[2] / 'server' / 'eeglab' / 'inspect.py'
    facts = json.loads(subprocess.check_output([sys.executable, '-I', str(reader), str(path)],
                       input=json.dumps([{'name': path.name, 'size': path.stat().st_size}]).encode()))
    assert facts['format'] == 'eeglab' and facts['channels'] == 2 and facts['samplesPerEpoch'] == 512
    eeg = io.loadmat(str(path), simplify_cells=True)['EEG']['data'][0].astype('<f8')
_, power = spectrum(eeg, 256, 8, 13)
assert red == 85 and dominant == 220 and abs(power-8) < 1e-10
print(json.dumps({'versions': {'numpy': np.__version__, 'scipy': scipy.__version__},
                  'tongue': {'sample': payload(card), 'mask': payload(mask), 'reference': red},
                  'audio': {'sample': payload(audio), 'reference': 44100/lag,
                            'knownHz': 110, 'dominantHz': dominant, 'lag': lag},
                  'eeg': {'sample': payload(eeg), 'reference': power, 'inspection': facts}}, allow_nan=False))
