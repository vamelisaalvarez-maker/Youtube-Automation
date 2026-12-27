# Fact checks for the first ten Shorts

Every number is recomputed by `python3 automation/facts.py`, which stops if a script claim no longer holds. Exact results are in `fact_values.json`.

| Short | Claim | How it was checked | Source |
|---|---|---|---|
| S01 | Seven planets overshoot the average Moon distance by about 3,700 km | Sum of mean diameters 380,016 km against the gap between the two surfaces | [NASA fact sheets](https://nssdc.gsfc.nasa.gov/planetary/factsheet/) |
| S01 | At the farthest they fit | Same sum, Moon at 405,500 km, 17,400 km left over | same |
| S02 | One gold cube is about 22.5 m wide | 219,891 tonnes at 19.3 t per cubic meter. Latest figure of 224,200 tonnes gives 22.6 m | [World Gold Council](https://www.gold.org/goldhub/data/above-ground-stocks) |
| S02 | Same weight as the iron in 30 Eiffel Towers | 219,891 / 7,300 = 30.1 | [Eiffel Tower](https://www.toureiffel.paris/en/the-monument/key-figures) |
| S03 | $1 million is 1.09 m, $1 billion 1,092 m, $1 trillion 1,092 km | $100 notes at 0.0043 in, flat | [US Bureau of Engraving and Printing, archived](https://webharvest.gov/peth04/20041015012917/http://www.moneyfactory.com/section.cfm/19) |
| S04 | 54 minutes to the bottom | 1 kg steel sphere, drag 0.47, still seawater, about 3.4 m/s for 10,935 m. A real ball could wobble or speed up, so say "about" in replies | [NOAA](https://oceanservice.noaa.gov/facts/oceandepth.html) |
| S05 | 7.5 laps a second, 1.26 s to the Moon, 8 min 19 s to the Sun, 3 min to Mars at its closest | Distance divided by 299,792 km/s | NASA fact sheets |
| S05 | "Watch this about seven times" | 182 s divided by 26.1 s = 7.0 | Own arithmetic |
| S06 | Water balls of 1,385 km, 273 km and 56 km | Published volumes turned into spheres | [USGS](https://www.usgs.gov/water-science-school/science/how-much-water-there-earth) |
| S07 | Rings about 270,000 km wide and about 10 m thick in most places | Ratio against 0.1 mm paper gives a sheet 2.7 km wide. Some parts are thicker, which is why the script says "in most places" | [NASA](https://science.nasa.gov/photojournal/saturns-rings-artists-concept/) |
| S07 | Edge on about every 15 years | Half of Saturn's 29.5 year orbit | [Space.com](https://www.space.com/stargazing/saturns-iconic-rings-will-disappear-this-weekend-heres-why) |
| S08 | More than the Sun, city sized, a sugar cube is a billion tons | 1.4 solar masses, 10 km radius | [NASA](https://science.nasa.gov/universe/neutron-stars-are-weird) |
| S08 | Coin lands at nearly 2,000 km/s from 1 m | v = sqrt(2 g h), g 190 billion times Earth's | Own arithmetic |
| S08 | Nearest known is about 400 light-years away | Estimates run from about 380 to 420 | [Chandra](https://www.chandra.si.edu/photo/2002/0211/index.html), [Wikipedia](https://en.wikipedia.org/wiki/RX_J1856.5%E2%88%923754) |
| S09 | 23 cm wide, 12,262 m deep, 180 C, almost 20 years, 0.2% of the way | 12.262 / 6,371 km = 0.19% | [Wikipedia](https://en.wikipedia.org/wiki/Kola_Superdeep_Borehole), [Atlas Obscura](https://www.atlasobscura.com/places/kola-superdeep-borehole) |
| S10 | Everyone fits in a ball 1 km wide | 8.2 billion people, 62 kg, 985 kg per cubic meter | [ScienceAlert](https://www.sciencealert.com/a-mathematician-calculated-the-size-of-a-giant-meatball-made-of-every-human) |
| S10 | Fits in the Grand Canyon 8,000 times | 4.17 trillion cubic meters divided by the ball. The park does not say exactly how it measured the volume | [US National Park Service](https://www.nps.gov/grca/learn/management/statistics.htm) |

## Known soft spots

- **S02:** estimates of all gold ever mined differ. We use the World Gold Council's.
- **S08:** "nearest one we know" could change with a new discovery.
- **S09:** some newer oil wells are longer, but they run sideways. Kola is still the deepest straight down.
