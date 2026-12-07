# CareerScope

CareerScope is a responsive job market dashboard with live remote-job search and skill-tag counts from Remotive. It works without an API key. The public Remotive feed can be delayed by up to 24 hours, contains remote jobs only, and asks sites that republish listings to link to the original Remotive listing and identify Remotive as the source. [API documentation](https://github.com/remotive-com/remote-jobs-api).

## Publish with GitHub Pages

1. Create a public GitHub repository and add the contents of this folder at the repository root.
2. In the repository, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**.
3. Open **Actions** and allow workflows if GitHub asks. The included workflow downloads the live feed, generates a fresh `jobs.json` in the build workspace, and publishes the site without pushing generated data back into the repository.
4. Open **Settings → Pages** to get the public website URL.

The workflow refreshes the feed every eight hours (three calls per day), on each push to `main`, and when manually triggered. It publishes the current source listings, live skill tag counts, and posting-month counts. It does not save historical snapshots.

## Run locally

Install Node.js 20 or newer, run `npm start` in this folder, and open `http://localhost:3000`. The server fetches the public feed and caches it for eight hours. Alternatively, run `node update-feed.mjs` to create `jobs.json` and serve the folder over HTTP.

If `RAPIDAPI_KEY` is configured on a Node host, the backend can use JSearch for country-specific queries. This is optional; never put API keys in `index.html` or commit them.

## Data limits

Live: current remote job listings, their available salary text, provider tags, and posting-month counts. Remotive may delay listings by up to 24 hours.

Illustrative examples: salary trend line, salary by location, hiring-growth percentages, skill salary premiums, and career forecast. These are not derived from a stored historical dataset or an AI model.

