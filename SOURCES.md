# Data, tools and references

Everything this project uses that we did not make ourselves. Each item says what
it is used for. Addresses were read during the hackathon, on 14 November 2026.

## NASA data and resources

| What | Used for | Where |
|---|---|---|
| JPL Horizons System (API) | Reference directions of the Sun and the Earth from points on the Moon. Our engine is tested against 6,430 of its values. | https://ssd.jpl.nasa.gov/horizons/ |
| JPL DE440 planetary and lunar ephemeris (`de440s.bsp`) | Positions of the Sun, Earth and Moon behind the tables in `data/eph/`. | https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/planets/ |
| DE440 lunar orientation (`moon_pa_de440_200625.bpc`, `moon_de440_250416.tf`) | Rotation and libration of the Moon, MOON_ME frame. | https://naif.jpl.nasa.gov/pub/naif/generic_kernels/ |
| NAIF generic kernels `naif0012.tls`, `pck00011.tpc` | Leap seconds and body constants. | https://naif.jpl.nasa.gov/pub/naif/generic_kernels/ |
| NAIF SPICE Toolkit | Reading the kernels above. | https://naif.jpl.nasa.gov/naif/toolkit.html |
| LOLA south pole elevation models `LDEM_80S_80MPP_ADJ.TIF` and `LDEM_60S_240MPP_ADJ.TIF`, NASA Goddard PGDA, "A New View of the Lunar South Pole from LOLA" | Terrain horizons in `data/horizons/`. | https://pgda.gsfc.nasa.gov/products/90 |
| Lunar Polar Illumination maps `AVGVISIB_*`, NASA Goddard PGDA | Published long-term sunlight and Earth visibility, compared with ours in the validation table. Only the pixels around our sites were read. | https://pgda.gsfc.nasa.gov/products/69 |
| NASA SP-4029, Apollo by the Numbers, table "LM Lunar Landing" and the Apollo 16 summary | Landing times and Sun angles of the Apollo landings. | https://www.nasa.gov/wp-content/uploads/static/history/SP-4029/Apollo_18-27_LM_Lunar_Landing.htm |
| NASA NSSDCA, lunar landing site coordinates | Coordinates of the Apollo Lunar Modules. | https://nssdc.gsfc.nasa.gov/planetary/lunar/lunar_sites.html |
| LROC image releases 1407 and 1408 (NASA/GSFC/Arizona State University) | Coordinates of the Blue Ghost Mission 1 and IM-2 Athena landers. | https://lroc.im-ldi.com/images/1407 and https://lroc.im-ldi.com/images/1408 |
| NASA, "NASA's LRO Images Intuitive Machines' Odysseus Lander" | Coordinates and elevation of the IM-1 Odysseus lander. | https://www.nasa.gov/missions/lro/nasas-lro-images-intuitive-machines-odysseus-lander/ |
| NASA Moon Trek and LROC QuickMap | Linked from every site so the place can be inspected in NASA's own tools. | https://trek.nasa.gov/moon/ and https://quickmap.lroc.im-ldi.com/ |
| LOLA 20 m south pole elevation model `LDEM_80S_20MPP_ADJ.TIF` and its error map `LDEM_80S_20MPP_ADJ_ERR.TIF`, NASA Goddard PGDA | Horizons of the listed ridge sites and Athena, and terrain tiles for the 100 km square around the pole. Read over HTTP range requests; only small windows were read. | https://pgda.gsfc.nasa.gov/products/90 |
| LROC image releases 1314, 1358, 1374 and 1302 (NASA/GSFC/Arizona State University) | Coordinates of Chandrayaan-3, SLIM and Chang'e 6, and of the HAKUTO-R Mission 1 impact site; SLIM's touchdown time; the time contact with HAKUTO-R was lost. | https://www.lroc.asu.edu/images/1314 , https://www.lroc.asu.edu/images/1358 , https://lroc.im-ldi.com/images/1374 , https://www.lroc.asu.edu/images/1302 |
| NASA CLPS press kit, February 2025 | Landing sites of upcoming CLPS flights: Reiner Gamma for IM-3, Mons Mouton for Griffin Mission 1. | https://nasa.gov/wp-content/uploads/2025/02/np-2025-02-005-jsc-clps-intuitive-machines-press-kit-508-2-25-25.pdf |
| NASA mission blog, 6 March 2025, and NASA's Odysseus image release | Touchdown times of IM-2 Athena and IM-1 Odysseus. | https://www.nasa.gov/blogs/missions/2025/03/06/intuitive-machines-mission-lands-near-south-pole-carrying-nasa-science/ |
| NASA event page, Astrobotic Griffin-1 | Where that mission is going (Nobile crater), for the note on the Athena site. | https://www.nasa.gov/event/clps-flight-astrobotics-griffin-mission-one/ |
| JAXA press release, 25 January 2024 | SLIM's solar cells facing west, for the note on the SLIM site. | https://global.jaxa.jp/press/2024/01/20240125-1_e.html |
| George et al., Artemis III Site Selection Update, NASA NTRS 20250011660 | The criterion the forgiveness map shows: regions with reduced sensitivity to timing uncertainties are favoured. | https://ntrs.nasa.gov/citations/20250011660 |
| USGS Gazetteer of Planetary Nomenclature (IAU names) | Centre of Reiner Gamma. | https://planetarynames.wr.usgs.gov/Feature/4987 |
| SLDEM2015, the merged LOLA and SELENE (Kaguya) Terrain Camera elevation model, 512 and 128 pixels per degree, NASA PDS Geosciences Node data at MIT | Terrain horizons of the listed sites between 60 S and 60 N. Read over HTTP range requests, only around each site (about 15 MB per site). Kaguya is a JAXA mission. | https://pgda.gsfc.nasa.gov/products/54 and http://imbrium.mit.edu/DATA/SLDEM2015/ |
| LOLA 60 m south pole elevation model `LDEM_60S_60MPP_ADJ.TIF`, NASA Goddard PGDA | Ground within 25 km of Chandrayaan-3. | https://pgda.gsfc.nasa.gov/products/90 |
| LOLA 10 m south pole elevation model `LDEM_83S_10MPP_ADJ.TIF`, NASA Goddard PGDA | Measuring how much the ridge horizons change from the 20 m to the 10 m map; that measured change sets the default range on the page. | https://pgda.gsfc.nasa.gov/products/90 |

## Other sources

| What | Used for | Where |
|---|---|---|
| Firefly Aerospace, Blue Ghost Mission 1 live updates | Touchdown time, published times of the eclipse of 14 March 2025 at the landing site, and the hours of daylight of the mission. | https://fireflyspace.com/news/blue-ghost-mission-1-live-updates/ |

## Software

| What | Licence | Used for |
|---|---|---|
| Python 3.12, NumPy | PSF, BSD | data preparation and validation scripts |
| SpiceyPy (Python wrapper of the SPICE Toolkit) | MIT | data preparation and validation scripts |
| Rasterio (GDAL) | BSD, MIT | reading the elevation and illumination maps |
| Numba | BSD | the forgiveness map computation |
| Pillow | MIT-CMU (HPND) | the shaded relief pictures of the site picker |
| PyMuPDF | AGPL 3.0 | putting the seven slide pictures into `slides.pdf` (`slides/make_pdf.py`); used as a tool, not shipped |
| qrcode (Python) | BSD | the QR code on the last slide |
| Node.js | MIT | running the tests and building the validation table |
| Inter (Rasmus Andersson) and Space Grotesk (Florian Karsten), served by Google Fonts | SIL Open Font License 1.1 | the type on the page; https://fonts.google.com/specimen/Inter and https://fonts.google.com/specimen/Space+Grotesk |

The page itself uses no third party library. Its two fonts load from Google Fonts; if they cannot load, the page falls back to the system font.

## References

- Barker, M. K., et al. (2023). A New View of the Lunar South Pole from the Lunar
  Orbiter Laser Altimeter (LOLA). Planetary Science Journal, 4, 183.
  https://doi.org/10.3847/PSJ/acf3e1 . The elevation models.
- Mazarico, E., et al. (2011). Illumination conditions of the lunar polar regions
  using LOLA topography. Icarus, 211, 1066-1081.
  https://doi.org/10.1016/j.icarus.2010.10.030 . The illumination maps.
- Gläser, P., et al. Illumination conditions at the lunar poles: Implications for
  future exploration. NASA NTRS 20170007365.
  https://ntrs.nasa.gov/citations/20170007365 . Coordinates of the well lit ridge
  sites (Table 1), and the published values our 20 m results are checked against
  (Tables 1 and 2).
- Shirley, M., Balaban, E. (2022). An Overview of Mission Planning for the VIPER
  Rover. NASA NTRS 20220008301. https://ntrs.nasa.gov/citations/20220008301 .
  The 50 hour shadow survival example and the constraint "lighting when Earth
  below horizon".
- Barker, M. K., et al. (2016). A new lunar digital elevation model from the Lunar
  Orbiter Laser Altimeter and SELENE Terrain Camera. Icarus, 273, 346-355.
  https://doi.org/10.1016/j.icarus.2015.07.039 . SLDEM2015.
- NASA (2023). Lunar Surface Data Book, ACD-50044 Revision A. NASA NTRS
  20230007818. https://ntrs.nasa.gov/citations/20230007818 . The 85 hour and
  150 hour darkness figures.

## Notes on frames and definitions

- The elevation models are in the MOON_ME frame of the DE421 ephemeris. Our Sun
  and Earth positions are in the MOON_ME frame of the NAIF kernel
  `moon_de440_250416.tf`, which that kernel defines as "closely aligned with the
  lunar mean Earth/polar axis frame associated with the planetary ephemeris
  DE421". So the terrain and the sky are in the same frame.
- Heights are above a sphere of 1737.4 km.
- "Sun up" by default means any part of the solar disc is above the terrain, the
  definition NASA's illumination maps use. The page lets you change it.

## Material prepared before the hackathon

The rules allow studying the topic before the start. We read NASA reports and
papers and wrote study notes and small learning exercises. None of that code is
in this repository. Sources that shaped a statement or a number in the project
are listed above.
