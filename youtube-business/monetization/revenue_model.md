# Revenue model and roadmap

**A new channel may earn nothing for a long time, and that includes a year or more.** The figures below are arithmetic on assumptions. They aren't predictions, and none is guaranteed.

## Scenarios

<!-- forecast -->
<!-- /forecast -->

Change the inputs in `scenarios.json`, then run `python3 tools/studio.py forecast`. Your own time isn't included as a cost. At 10 hours a week it would be about 500 hours.

### Assumptions
| | Conservative | Moderate | Optimistic | Basis |
|---|--:|--:|--:|---|
| Long-form views in 12 months | 6,000 | 60,000 | 250,000 | About 115, 1,150 and 4,800 a video over 52 videos. The last is above what a 57,000-subscriber Sheets channel typically gets [C3], so treat it as exceptional |
| Average view | 3 min | 3.5 min | 4 min | Assumption |
| Watch hours | 300 | 3,500 | 16,667 | Views × minutes ÷ 60 |
| Reaches 8,000 hours for ads? | No | No | After about 120,000 views | Rule from 1 Feb 2027 [P5]. Also needs 1,000 subscribers |
| Views that can earn ads | 0 | 0 | 130,000 | 250,000 − 120,000. Generous: it ignores review time and views with no ads |
| RPM | $2.00 | $2.30 | $4.00 | Published middle values run from $2.01 (business) to $10.22 (education) [S1] |
| Affiliate clicks | 60 | 600 | 3,750 | 1% to 1.5% of views. Assumption |
| Affiliate conversion | 0% | 1.5% | 2% | Assumption |
| Commission per sale | $20 | $25 | $30 | Assumption. Published terms conflict |
| Product page visits | 120 | 1,200 | 7,500 | 2% to 3% of views. Assumption |
| Product conversion | 0% | 1.5% | 2% | Assumption |
| Product price | $19 | $19 | $19 | Near a bundle seen at $18.18 [S8] |
| Selling fee | 10% + $0.50 | 10% + $0.50 | 10% + $0.50 | Reported Gumroad rate [S12]. Card processing may be extra |
| Sponsorship | $0 | $0 | $300 | One small deal. Assumption |
| Services | $0 | $240 | $900 | 0, 2 and 6 paid sheet reviews. Assumption |
| Costs | $60 | $150 | $400 | Microphone, optional tools, domain |

### Formulas
- Ads = monetized views ÷ 1,000 × RPM
- Affiliate = qualified clicks × conversion rate × commission
- Product = qualified visitors × conversion rate × price

Replace each assumption with your measured number as soon as you have one.

## Roadmap

| When | Income route | Notes |
|---|---|---|
| **Now** (nothing to join) | Free template to learn what people need. A small number of paid sheet reviews, if you want client work | Education and spreadsheet help only, not financial advice |
| **Needs an audience** | Paid planner. Email list. Affiliate links for tools you use | Build the planner only after the demand test in `digital_product_ideas.md` |
| **Needs YouTube eligibility, early tier** | Memberships, Super Thanks, Shopping | 500 subscribers, 3 uploads in 90 days, 3,000 hours or 3M Shorts views [P4] |
| **Needs YouTube eligibility, full** | Ads and YouTube Premium share | 1,000 subscribers and, from 1 Feb 2027, 8,000 hours or 20M Shorts views [P5] |
| **Needs a reputation** | Sponsorships, workshops | See `sponsorship_strategy.md` |
| **Needs more investment** | Mini-course, bookkeeping-tool integrations | Only after the planner sells |

**Shorts are for reach, not income.** Published middle RPM is $0.07 to $0.20 [S2]. At $0.10, 100,000 views is about $10. From 1 February 2027 a channel also needs 10 million qualified Shorts views in the last 90 days to earn from Shorts at all [P5].
