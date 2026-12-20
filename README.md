# STABench project page

This branch holds the project page for *Benchmarking vision-language models for surgical action anticipation* ([arXiv:2612.24762](https://arxiv.org/abs/2612.24762)). The benchmark code and data are on the [`main`](https://github.com/vios-s/STABench/tree/main) branch.

Live page: https://vios-s.github.io/STABench/ (Chinese: add `?lang=zh`)

## How it is published

Every push to this branch runs `.github/workflows/pages.yml`, which copies `index.html`, `404.html`, `sitemap.xml`, `assets/`, `css/`, `js/` and `vendor/` into the published site. `dev/` and `tools/` are not published.

## Preview locally

```bash
python -m http.server 5191
```

Then open http://localhost:5191/. The page is static: no build step.

## Credits

Surgical video frames are from CholecT50 (CC BY-NC-SA 4.0). Fonts and GSAP carry their own licences in `assets/fonts/` and `vendor/`.
