"""Download the public datasets used to train the model (run from the project root):

    python dataset/download_dataset.py

1. Malicious/benign URL dataset (~420k URLs, columns url,label good/bad)
   Source: Faizan Ahmad, "Using machine learning to detect malicious URLs"
   https://github.com/faizann24/Using-machine-learning-to-detect-malicious-URLs
2. Top 100k popular domains list (used as extra legitimate homepages + reputation feature)
   Source: https://github.com/zer0h/top-1000000-domains
4. UCI SMS Spam Collection (text-message scam model)
   Source: https://archive.ics.uci.edu/dataset/228/sms+spam+collection (mirror: justmarkham/pycon-2016-tutorial)
3. OpenDNS top domains (legitimate examples incl. subdomains)
   Source: https://github.com/opendns/public-domain-lists
"""
import csv
import os
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
FEATURE_DATA = os.path.join(HERE, "..", "backend", "app", "machine_learning", "data")
URLS = {
    "urls_faizann24.csv": "https://raw.githubusercontent.com/faizann24/Using-machine-learning-to-detect-malicious-URLs/master/data/data.csv",
    # UCI SMS Spam Collection (5,574 SMS, ham/spam) - trains the message/SMS scam text model.
    # Stored as .tsv so it is NOT mixed into the URL training CSVs.
    "sms_spam.tsv": "https://raw.githubusercontent.com/justmarkham/pycon-2016-tutorial/master/data/sms.tsv",
}
TOP100K = "https://raw.githubusercontent.com/zer0h/top-1000000-domains/master/top-100000-domains"
OPENDNS = "https://raw.githubusercontent.com/opendns/public-domain-lists/master/opendns-top-domains.txt"


def fetch(url: str) -> bytes:
    print("downloading", url)
    with urllib.request.urlopen(url, timeout=120) as r:  # fixed, trusted URLs only
        return r.read()


def main() -> None:
    for name, url in URLS.items():
        path = os.path.join(HERE, name)
        if not os.path.exists(path):
            open(path, "wb").write(fetch(url))
    top = [l.strip() for l in fetch(TOP100K).decode().splitlines() if l.strip()]
    os.makedirs(FEATURE_DATA, exist_ok=True)
    open(os.path.join(FEATURE_DATA, "top_domains.txt"), "w").write("\n".join(top) + "\n")
    odns = [l.strip() for l in fetch(OPENDNS).decode().splitlines() if l.strip()]
    legit = list(dict.fromkeys(top[:30000] + odns))
    with open(os.path.join(HERE, "legit_top_domains.csv"), "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["url", "label"])
        w.writerows([d, "good"] for d in legit)
    print(f"done: {len(legit):,} legitimate domains + URL dataset in {HERE}")


if __name__ == "__main__":
    main()
