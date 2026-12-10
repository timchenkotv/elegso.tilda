# Public case publisher

VM240 resolves `law.elegso.ru` to the LAN7 internal TLS HAProxy VIP `172.16.7.9`
using the narrow managed hosts block in `law-api-hosts.conf`. The public-IP
hairpin from VM240 is not available; direct VM805 HTTP is correctly blocked by
its firewall. Deployment applies only this hostname mapping, preserves other
hosts entries and refuses a conflicting unmanaged mapping. HTTPS names,
certificate verification, public document URLs and firewall policy stay
unchanged. No employee/client IP is used.

Case illustrations are selected separately in the announcement's Publication and
SEO tab in INELSIBI.PRAVO. The publisher receives only an explicitly published
descriptor, downloads the exact original into the generated case directory and
checks byte size and SHA-256. The original is never resized or re-encoded. After
verification, the publisher creates a separate, versioned 720 × 405 WebP
thumbnail for catalogue cards, the shared carousel feed and the displayed image
on case detail pages. Clicking a detail image opens the exact original. Same-SHA
originals and valid version-matched WebP thumbnails are reused from the preceding
release; any failed download, verification or thumbnail conversion
retains the whole previous release. Clearing the selection removes both files on
the next successful publication. Existing public caches are not a confidential-file
revocation mechanism.

The publisher host needs the system Python Pillow package with WebP support before
deploying this version:

```bash
sudo apt-get install python3-pil
/usr/bin/python3 -c 'from PIL import Image; assert Image.registered_extensions()[".webp"] == "WEBP"'
```

The catalogue HTML contains titles, summaries and metadata. Full public case
search text lives in `/cases/search-index.json` and is requested only when a
visitor types a search term. Category filtering does not request that file.
The search index is built inside the same atomic release as the cards, carousel
feed and case pages.

`publish.py` reads only the anonymous public API of INELSIBI.PRAVO. Drafts,
unreviewed announcements and unpublished material nodes cannot enter the site
because the source API does not return them.

The production timer runs approximately every three hours with a randomized
delay. A normal run performs one catalogue request and compares its stable
revision with the active projection. If the catalogue and frontend inputs are
unchanged, the publisher exits immediately: it does not request each case,
download materials, render HTML or switch releases. Detailed case requests and
an atomic rebuild happen only after the catalogue or frontend revision changes.

The publisher renders `/cases/`, one static page per case and a combined
`sitemap.xml`. Each build is written to a content-addressed release directory;
the `current` symlink is switched only after every page has been generated.
The previous release therefore remains live if the API or rendering fails.

Published PDF and raster-image materials keep their folder hierarchy and are
shown in one lazy-loaded carousel. Only the active document is requested from
the source API; visitors can move between files, open the original or download
it.

Production paths:

- source template: `/srv/www/elegso.ru/current/www`;
- generated releases: `/srv/www/elegso.ru/generated/releases`;
- active generated release: `/srv/www/elegso.ru/generated/current`;
- source API: `https://law.elegso.ru/api/v1/public/legal-case-announcements`.

Manual refresh:

```bash
sudo systemctl start elegso-case-publisher.service
sudo journalctl -u elegso-case-publisher.service -n 100 --no-pager
```
