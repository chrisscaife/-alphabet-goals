"""Count each player's recorded international goals, match by match.

Source: goalscorers.csv from github.com/martj42/international_results. It leaves out
most friendlies, so these are minimums, not totals. build_intl.py uses them
to lift figures that are too low.

Writes data/intl_goal_counts.tsv: name, country, goals
"""
import collections, csv, io, urllib.request

URL = "https://raw.githubusercontent.com/martj42/international_results/master/goalscorers.csv"
NAMES = {  # country names in the record -> names in intl.txt
    "Republic of Ireland": "Ireland", "Turkey": "T\u00fcrkiye", "Cura\u00e7ao": "Curacao",
    "Bosnia and Herzegovina": "Bosnia-Herzegovina", "Gambia": "The Gambia", "German DR": "East Germany",
    "Hong Kong": "Hongkong", "Ivory Coast": "Cote d'Ivoire", "North Korea": "Korea, North",
    "South Korea": "Korea, South", "Saint Kitts and Nevis": "St. Kitts & Nevis",
    "Saint Vincent and the Grenadines": "St. Vincent & Grenadinen", "Taiwan": "Chinese Taipei",
}

def main():
    text = urllib.request.urlopen(URL, timeout=60).read().decode("utf-8")
    goals, years = collections.Counter(), collections.defaultdict(set)
    for r in csv.DictReader(io.StringIO(text)):
        if r["own_goal"] == "TRUE" or not r["scorer"]:
            continue
        k = (r["scorer"], NAMES.get(r["team"], r["team"]))
        goals[k] += 1
        years[k].add(int(r["date"][:4]))
    with open("data/intl_goal_counts.tsv", "w", encoding="utf-8", newline="\n") as f:
        f.write("name\tcountry\tgoals\n")
        for (n, c), g in sorted(goals.items()):
            # one-word names and long gaps can be two different players
            if " " in n and max(years[n, c]) - min(years[n, c]) <= 22:
                f.write(f"{n}\t{c}\t{g}\n")

if __name__ == "__main__":
    main()
