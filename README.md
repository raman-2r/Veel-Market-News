# Veel Market News

Use Node 22.13 or later. Run npm ci, copy .env.example to .env, and set ATLAS_ORIGIN to your Atlas browser origin. Set VEEL_GRAPHQL_URL to its matching Veel gateway. Run npm start and set Atlas NEXT_PUBLIC_MARKET_NEWS_API_URL to http://localhost:4000/graphql.

Edit sources.json to select official competitor RSS or Atom feeds. Each entry contains brand, url (HTTPS feed), nicheId (actual Veel niche ID), and country (matches the saved business country ignoring case). Use five to ten brands per market. An optional match field holds a case-insensitive regular expression; the collector keeps only items whose title or excerpt matches it, which narrows broad industry feeds to the market.

Run npm run collect once, then schedule the same command every minute from this directory. For example, use a cron entry with the absolute project path and npm on PATH:

    * * * * * cd /Users/raman-2r/veel/Repos/market-news-backend && npm run collect

Set DATABASE_URL in the private backend .env to the pooled Neon Postgres connection string. The API and collector must share it. The first startup creates the market_news_stories and market_news_analysis tables. The authenticated business country and active niche IDs scope every feed query. Run `node worker.js` as a long-running worker for immediate collection followed by checks every minute. Use either the worker or cron.

## Competitor website monitoring

Add operator-selected newsroom or blog indexes to sources.json. Example (replace every example value with the real market and source):

    [{"type":"website","brand":"Example Brand","url":"https://example.org/news","linkSelector":"main h2 a[href]","nicheId":"actual-veel-id","nicheName":"Skincare","country":"NP"}]

The collector checks robots.txt and reads at most ten same-origin article links per index. It extracts a headline, excerpt and published date from static HTML. Undated pages and stories older than seven days are skipped. Configure a local Ollama instance with a chat model and set RELEVANCE_MODEL to its installed model name. Website scoring requires the model. RSS uses it when configured.

The model scores source evidence for each market. Scores are cached by model and input. Scores below 60 are hidden. The five highest-ranked stories carry their AI relevance and a count of distinct qualifying stories for that competitor in the business’s markets over seven days. Atlas renders these through the existing metrics field.

Signed-in profiles register their country and niche names in market_news_topics. Each collection checks configured sources and searches for business events mentioning known category peers. Publisher stories are stored in market_news_stories with discovered=true.
