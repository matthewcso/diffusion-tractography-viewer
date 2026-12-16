import json, hashlib, requests, concurrent.futures, time, os
from pathlib import Path

root = Path(os.environ.get("MRI_SOURCE", "data/raw/ds004910"))
keys = json.loads(Path(__file__).with_name("source-files.json").read_text())


def download(row):
    k, n, h = row
    p = root / k
    p.parent.mkdir(parents=True, exist_ok=True)
    if (
        p.exists()
        and p.stat().st_size == n
        and hashlib.file_digest(open(p, "rb"), "md5").hexdigest() == h
    ):
        return
    for i in range(5):
        try:
            with requests.get(
                "https://s3.amazonaws.com/openneuro.org/ds004910/" + k,
                stream=True,
                timeout=90,
            ) as r:
                r.raise_for_status()
                hh = hashlib.md5()
                with open(str(p) + ".part", "wb") as out:
                    for chunk in r.iter_content(524288):
                        out.write(chunk)
                        hh.update(chunk)
                assert h == hh.hexdigest()
                os.replace(str(p) + ".part", p)
                print(k, n, flush=True)
                return
        except Exception as e:
            print(k, str(e), flush=True)
            time.sleep(3 + i)
    raise IOError(k)


with concurrent.futures.ThreadPoolExecutor(6) as pool:
    list(pool.map(download, sorted(keys, key=lambda row: row[1])))
