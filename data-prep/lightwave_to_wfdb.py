#!/usr/bin/env python3
"""lightwave_to_wfdb.py - turn a PhysioNet LightWAVE export into local WFDB records in data-prep/raw/.

Used in this build because the workspace could not download from PhysioNet directly: the stored ADC samples of
records 118, 119 (mitdb), bw, em, ma and 118e06 (nstdb), seconds 300-420, were fetched in a browser from
https://physionet.org/lightwave/server and saved as one JSON file. This script writes them back as WFDB records
(format 16, the original gain and baseline) so prepare_data.py reads them with wfdb like any downloaded record.
With internet access, use  prepare_data.py --download  instead.

    python data-prep/lightwave_to_wfdb.py n2s_physionet_excerpts_300-420s.json
"""
import json, os, sys
import numpy as np
import wfdb

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw')


def header_fields(text, signal):
    for line in text.splitlines()[1:]:
        p = line.split()
        if len(p) >= 9 and p[-1] == signal:
            gain_field = p[2]
            gain = float(gain_field.split('(')[0]) or 200.0                   # a gain of 0 in the header means the default, 200
            adczero = int(p[4])
            baseline = int(gain_field.split('(')[1].rstrip(')')) if '(' in gain_field else adczero
            return gain, baseline, int(p[3])
    raise ValueError('signal not in header: ' + signal)


def main(path):
    b = json.load(open(path))
    os.makedirs(RAW, exist_ok=True)
    for name, r in b['records'].items():
        gain, baseline, adcres = header_fields(r['header'], r['signal'])
        d = np.asarray(r['samples'], dtype=np.int64).reshape(-1, 1)
        wfdb.wrsamp(name, fs=r['fs'], units=['mV'], sig_name=[r['signal']], d_signal=d, fmt=['16'], adc_gain=[gain],
                    baseline=[baseline], comments=[f"first_sample={r['first_sample']}", 'source: PhysioNet LightWAVE ' + r['db'],
                                                   'original header: ' + r['header'].splitlines()[1]], write_dir=RAW)
        print(f"{name}: {len(d)} samples from {r['first_sample']} (gain {gain}, baseline {baseline})")


if __name__ == '__main__':
    main(sys.argv[1])
