"""Hand labels: which regions show each object, judged by LOOKING at crops/rNN-vNN.jpg (contact sheets of
the best crop per region). Rule: a region is labelled with an object only if that object fills the MAJORITY
of its best crop (so the crop, and therefore the region centre, is on that object). Mixed crops (e.g. crab +
salmon + leaf in one frame, all 6 level-0 regions) are labelled with nothing and never count as a hit.
Ids are tied to the deterministic build (seeded k-means); FINGERPRINT guards against a stale build.
"""
TABLE = [9, 10, 11, 12, 15, 16, 19, 20, 23, 25, 26, 29,
         30, 33, 34, 35, 36, 37, 38, 39, 40, 41, 44, 47, 49, 50, 51, 52, 53, 55, 57, 58, 59, 60,
         62, 63, 65, 69, 71, 72, 73, 76, 81, 83, 86, 88, 89, 90, 92, 95, 98, 99, 100, 102, 104, 105, 109]
BOWL = [94, 97, 103]
CRAB = [13, 14, 31, 46, 61, 67, 77, 87, 96, 106]
LEAF = [43, 48, 64, 78, 79]
SALMON = [7, 22, 28, 32, 45, 54, 75, 80, 82, 84, 85, 101]
SAUCE = [54, 75, 80, 82, 84, 85]
LABELS = {"table": TABLE, "bowl": BOWL, "crab": CRAB, "leaf": LEAF, "salmon": SALMON, "sauce": SAUCE}
