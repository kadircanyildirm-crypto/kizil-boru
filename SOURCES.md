# Data, tools and references

Everything this project uses that we did not make ourselves. The list grows as
the work goes on.

## NASA data and resources

| What | Used for | Where |
|---|---|---|
| JPL Horizons System (API) | Reference values for the direction of the Sun and the Earth from points on the Moon. Our engine is tested against them. | https://ssd.jpl.nasa.gov/horizons/ |
| JPL DE440 planetary and lunar ephemeris (`de440s.bsp`) | Positions of the Sun, Earth and Moon behind the tables in `data/eph/`. | https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/planets/ |
| DE440 lunar orientation (`moon_pa_de440_200625.bpc`, `moon_de440_250416.tf`) | Rotation and libration of the Moon, MOON_ME frame. | https://naif.jpl.nasa.gov/pub/naif/generic_kernels/ |
| NAIF generic kernels `naif0012.tls`, `pck00011.tpc` | Leap seconds and body constants. | https://naif.jpl.nasa.gov/pub/naif/generic_kernels/ |
| NAIF SPICE Toolkit | Reading the kernels above. | https://naif.jpl.nasa.gov/naif/toolkit.html |

## Software

| What | Licence | Used for |
|---|---|---|
| Python 3.12, NumPy | PSF, BSD | data preparation and validation scripts |
| SpiceyPy (Python wrapper of the SPICE Toolkit) | MIT | data preparation and validation scripts |
| Node.js | MIT | running the tests |

## Material prepared before the hackathon

The rules allow studying the topic before the start. We read NASA reports and
papers and wrote study notes and small learning exercises. None of that code is
in this repository. Sources that shaped a statement or a number in the project are
cited next to it and listed here.

## References

(added as they are used)
