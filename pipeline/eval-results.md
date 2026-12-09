# Eval results

Model `openai/clip-vit-base-patch16`, 110 regions, threshold **0.8590** (chosen on the tune split only, max balanced accuracy 0.917).

Hit rule: the top-1 region (max relevancy) is a hit when its id is in the labelled set for that object. Labelling: I viewed the best crop of every level-2 region (contact sheets of crops/) and tagged a region with an object only if that object fills the majority of the crop (`pipeline/labels.py`). Tags were frozen as COLMAP point sets (`point_labels.json`); for any clustering a region counts as 'on' an object if >=60% of its points carry that tag, so coarse mixed regions (whole bowl) never count as a hit. `pass` for a positive = hit AND rel >= threshold; for a negative = rel < threshold. Tune and held-out queries are disjoint phrasings; the threshold was chosen on tune only. Temperature and fine-first delta were chosen by grid search on the tune split only (see summary). Earlier k-sweeps (12/40/120, 8/30/150) gave no real gain.

| split | positives raw top-1 | positives pass | negatives rejected |
|---|---|---|---|
| tune | 5/6 | 5/6 | 5/5 |
| held_out | 7/8 | 7/8 | 6/6 |
| all | 12/14 | 12/14 | 11/11 |

| query | set | kind | rel | region (level) | pass | how labelled |
|---|---|---|---|---|---|---|
| green leaf | tune | positive | 0.9527 | 78 (L2) | yes | regions whose best crop is mostly green leaf / sprout |
| crab stick | tune | positive | 0.9999 | 87 (L2) | yes | regions whose best crop is mostly the orange crab-stick |
| wooden table | tune | positive | 0.9866 | 62 (L2) | yes | regions whose best crop is mostly wood table (incl. shadow on table) |
| salmon | tune | positive | 0.9996 | 84 (L2) | yes | regions whose best crop is mostly salmon cubes |
| raw salmon cubes | tune | positive | 0.9999 | 101 (L2) | yes | regions whose best crop is mostly salmon cubes |
| imitation crab | tune | positive | 0.8405 | 101 (L2) | NO | regions whose best crop is mostly the orange crab-stick |
| keyboard | tune | negative | 0.7563 | 38 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
| car | tune | negative | 0.2027 | 73 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
| spoon | tune | negative | 0.7883 | 92 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
| chopsticks | tune | negative | 0.8022 | 37 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
| smartphone | tune | negative | 0.6860 | 90 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
| black bowl | held-out | positive | 0.9600 | 75 (L2) | NO | regions whose best crop is mostly the black bowl |
| chili sauce | held-out | positive | 0.9965 | 85 (L2) | yes | regions whose best crop is mostly the red/orange sauce with chili flakes |
| microgreens | held-out | positive | 0.9787 | 64 (L2) | yes | regions whose best crop is mostly green leaf / sprout |
| sprouts | held-out | positive | 0.9811 | 64 (L2) | yes | regions whose best crop is mostly green leaf / sprout |
| wood surface | held-out | positive | 0.9972 | 62 (L2) | yes | regions whose best crop is mostly wood table (incl. shadow on table) |
| fish | held-out | positive | 0.9739 | 84 (L2) | yes | regions whose best crop is mostly salmon cubes |
| sweet chili oil | held-out | positive | 0.9897 | 84 (L2) | yes | regions whose best crop is mostly the red/orange sauce with chili flakes |
| orange crab sticks | held-out | positive | 0.9999 | 87 (L2) | yes | regions whose best crop is mostly the orange crab-stick |
| laptop | held-out | negative | 0.7656 | 94 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
| cat | held-out | negative | 0.3215 | 100 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
| coffee cup | held-out | negative | 0.7874 | 34 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
| banana | held-out | negative | 0.7465 | 77 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
| dog | held-out | negative | 0.4052 | 39 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
| bicycle | held-out | negative | 0.2976 | 100 (L2) | yes | negative: object absent from all 51 photos (checked contact sheets) |
