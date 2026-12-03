# Datasets

The CSV files are **not committed** (size/licensing). Download them with:

```bash
python dataset/download_dataset.py
```

| File | Rows | Source | Used for |
|---|---|---|---|
| `urls_faizann24.csv` | 420,464 (`url,label` good/bad) | [faizann24/Using-machine-learning-to-detect-malicious-URLs](https://github.com/faizann24/Using-machine-learning-to-detect-malicious-URLs) | main labelled phishing/malicious vs. legitimate URLs |
| `legit_top_domains.csv` | ~36k | [zer0h/top-1000000-domains](https://github.com/zer0h/top-1000000-domains) (top 30k) + [opendns/public-domain-lists](https://github.com/opendns/public-domain-lists) | extra legitimate homepages (fixes dataset bias) |
| `backend/app/machine_learning/data/top_domains.txt` | 100k | zer0h top-100k | offline reputation feature `domain_in_top_list` |

## Using the Kaggle dataset instead (or in addition)

The training script auto-detects these Kaggle layouts — just drop the CSV into this folder:

* **Phishing Site URLs** – `phishing_site_urls.csv` (`URL,Label` good/bad):
  https://www.kaggle.com/datasets/taruntiwarihp/phishing-site-urls
* **Malicious URLs dataset** – `malicious_phish.csv` (`url,type` benign/phishing/malware/defacement):
  https://www.kaggle.com/datasets/sid321axn/malicious-urls-dataset

Download from Kaggle (needs a free account) → unzip → copy the `.csv` here → `python -m app.machine_learning.train` (from `backend/`).
All `*.csv` files in this folder are combined, cleaned and de-duplicated automatically.

## Known dataset bias we fixed
In public URL datasets legitimate rows usually end with `/` while malicious ones don't, and almost every
legitimate URL has a long path. A naive model learns "no trailing slash = phishing" and flags `google.com`.
We (1) strip trailing slashes/scheme/`www.` during feature extraction, (2) add real popular homepages as
legitimate examples, and (3) evaluate with a **domain-grouped split** so no domain appears in both train and test.
