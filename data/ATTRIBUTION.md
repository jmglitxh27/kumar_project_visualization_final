# Data attribution

`ecg_excerpts.csv`, `trace_observation.csv` and the observation rows of `provenance.csv` contain a 10 s excerpt
(seconds 330 to 340, channel 0, 360 samples per second) of these PhysioNet records, converted to millivolts:

- MIT-BIH Arrhythmia Database, records 118 and 119 (signal MLII).
  Moody, G., & Mark, R. (2005). MIT-BIH Arrhythmia Database (version 1.0.0). PhysioNet. https://doi.org/10.13026/C2F305
  Moody GB, Mark RG. The impact of the MIT-BIH Arrhythmia Database. IEEE Eng in Med and Biol 20(3):45-50 (2001).
- MIT-BIH Noise Stress Test Database, noise records bw, em and ma (signal noise1) and the published mixture 118e06 (signal MLII).
  Moody, G. B., Muldrow, W. K., & Mark, R. G. (1984). A noise stress test for arrhythmia detectors. Computers in Cardiology, 11, 381-384.
  MIT-BIH Noise Stress Test Database (version 1.0.0). PhysioNet. https://doi.org/10.13026/C2HS3T
- PhysioNet: Goldberger, A., et al. (2000). PhysioBank, PhysioToolkit, and PhysioNet. Circulation 101(23):e215-e220.

Both databases are distributed under the Open Data Commons Attribution License v1.0 (ODC-By 1.0), as shown on their
PhysioNet project pages. How the excerpt was obtained in this build: the stored ADC samples were read from PhysioNet's
LightWAVE server (https://physionet.org/lightwave/server) in a browser, because the build workspace could not download
from physionet.org directly; each record's sum and hash were checked after the transfer, written back as local WFDB
records with data-prep/lightwave_to_wfdb.py, and read with wfdb by data-prep/prepare_data.py. With internet access,
`python data-prep/prepare_data.py --download` fetches the full records with wfdb instead.
