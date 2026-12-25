"""Read one reviewed EEGLAB channel and window. No MATLAB code or user paths."""
import importlib.metadata
import json
import os
from pathlib import Path
import resource
import runpy
import sys
import warnings


def check(ok, status=1):
    if not ok:
        sys.exit(status)


def read_window(path, request):
    from scipy.io import whosmat
    import numpy as np

    # Use the deployed preflight, size and scalar checks. This private Python
    # process requests only the additional channel metadata needed for selection.
    reader = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'eeglab' / 'inspect.py'))
    reader['FIELDS'].extend(['chanlocs', 'ref'])
    integer, text, scalar = reader['integer'], reader['text'], reader['scalar']
    with open(path, 'rb') as stream:
        check(stream.read(32).startswith(b'MATLAB 5.0 MAT-file'), 3)
    with warnings.catch_warnings():
        warnings.simplefilter('error')
        fields, _ = reader['load_v5'](path)
        variables = [name for name, _, _ in whosmat(path, appendmat=False)]
        check(len(set(variables)) == len(variables))

    members = request['members']
    c = request['conditions']
    channels = integer(fields['nbchan'], 4096)
    points = integer(fields['pnts'])
    check(integer(fields['trials']) == 1, 3)
    check(scalar(fields['srate']) == c['sampleRateHz'], 4)
    start = request['selection']['start']
    end = start + c['samples']
    check(0 <= start < end <= points, 5)

    # No positional fallback for unnamed leads. A numeric value alone cannot
    # distinguish volts, microvolts and ADC counts.
    locations = fields.get('chanlocs')
    check(isinstance(locations, np.ndarray) and locations.size == channels and
          sum(x > 1 for x in locations.shape) <= 1, 4)
    locations = locations.reshape(-1)
    labels = [text(getattr(item, 'labels', '')).strip() for item in locations]
    check(all(labels) and len(set(label.casefold() for label in labels)) == channels, 4)
    check(c['leadId'] in labels, 4)
    index = labels.index(c['leadId'])
    lead = locations[index]
    units = [text(getattr(lead, key)).strip() for key in ('unit', 'units') if hasattr(lead, key)]
    check(c['inputUnit'] == 'µV' and units and all(u in ('µV', 'μV', 'uV') for u in units), 4)
    if hasattr(lead, 'type'):
        check(text(lead.type).strip().lower() in ('', 'eeg'), 4)
    for ref in (fields.get('ref'), getattr(lead, 'ref', None)):
        if ref is not None:
            check(text(ref).strip() in ('', c['referenceId']), 4)

    data = fields['data']
    datfile = text(fields['datfile']) if 'datfile' in fields else ''
    if data.dtype.kind in 'SU':
        name = text(data)
        check(len(members) == 2 and name == members[1]['name'] and datfile in ('', name))
        check(channels * points * 4 == members[1]['size'] == os.path.getsize(path + '.fdt'))
        # Interleaved float32, all channels for each sample in file order.
        raw = np.memmap(path + '.fdt', mode='r', dtype='<f4', shape=(points, channels))
        selected = raw[start:end, index]
    else:
        check(len(members) == 1 and not datfile)
        check(data.dtype.kind == 'f' and data.dtype.itemsize in (4, 8), 3)
        check(data.nbytes <= reader['LOGICAL_LIMIT'])
        check(data.shape in ((channels, points), (channels, points, 1)))
        selected = data.reshape(channels, points)[index, start:end]

    # Preserve non-finite values for explicit failure by the feature operator.
    return np.asarray(selected, dtype='<f8').tobytes()


if __name__ == '__main__':
    try:
        resource.setrlimit(resource.RLIMIT_CPU, (30, 30))
        resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
        if sys.platform.startswith('linux'):
            limit = 1536 * 1024 * 1024
            _, hard = resource.getrlimit(resource.RLIMIT_AS)
            if hard != resource.RLIM_INFINITY:
                limit = min(hard, limit)
            resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
        pinned = {'numpy': '2.5.1', 'scipy': '1.18.0', 'h5py': '3.16.0'}
        check(all(importlib.metadata.version(k) == v for k, v in pinned.items()), 2)
        sys.stdout.buffer.write(read_window(sys.argv[1], json.load(sys.stdin)))
    except (ImportError, importlib.metadata.PackageNotFoundError, MemoryError):
        sys.exit(2)
    except Exception:
        # Never surface MAT field contents, data, member names or temporary paths.
        sys.exit(1)
