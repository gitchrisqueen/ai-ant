# What the published page counts

The page at <https://gitchrisqueen.github.io/ai-ant/> counts a few actions and errors. The goal is to see what
people use and what breaks. There are no cookies, no recordings and no visitor IDs, and nothing is stored in your
browser for this. The code is [`web/usage.js`](../web/usage.js). No analytics library is loaded.

## The list

| Name | What it means | Sent with it |
|---|---|---|
| page opened | the home page, the simulation or the Arena | `page` |
| colony watched | the simulation was open and running for a minute | nothing more |
| setting changed | which setting, never its value | `setting` |
| tool used | which field tool | `tool` |
| nest opened | flat or 3D | `view` |
| match run | shipped or pasted setups, and whether it ended | `setups`, `ended` |
| standings opened | nothing more | nothing more |
| entry guide opened | nothing more | nothing more |
| frame rate | the middle frame rate over 30 seconds (an iPhone in Low Power Mode stops at 30 frames a second), and phone, tablet or desktop | `fps`, `device`, `quality`, `three_d` |
| page error | the kind of error, the file and the line | `kind`, `file`, `line`, `message` |

- "Pasted" setups are those that differ from the ones that come with the page: pasted, typed or changed.
- `quality` is the drawing quality, full or light. `three_d` says whether the 3D nest view was open.
- `message` is sent only when it is exactly one of a short list of common browser messages in the code.
- "Standings opened" is not sent yet: the page has no standings.

Each count also carries the site's version, and three fixed values: the same visitor word (`visitor`) for
everyone, "make no person profile" and "look up no location".

## Limits

For each load of a page, each name is sent at most once. "Page opened" is sent once for each page and "nest
opened" once for each view. At most 5 different page errors are sent, and at most 20 requests in all. A request
that fails is dropped: it is not tried again and not kept.

## Never sent

The address after `#` or `?`, anything typed or pasted, names, recordings, seeds, and a number that links two
visits. The page's address, its title, your browser's name and the page you came from are not put in a count.

## Where it goes

To [PostHog](https://posthog.com), at `us.i.posthog.com`. As with any web server, the service sees your IP address
and your browser's usual request headers when a request arrives. The project is set to discard the IP address
([checked on 2026-12-31 UTC](https://github.com/gitchrisqueen/ai-ant/issues/154#issuecomment-8241490029)).

## How to stop it

Turn on [Global Privacy Control](https://globalprivacycontrol.org) or "Do Not Track", two privacy settings some
browsers have. Then nothing is sent. A content blocker that blocks PostHog works too.

## A fork or a local copy

Only the address above sends. A local copy, a fork on another address and the single-file build send nothing. To
count on your own site, change `HOST`, `ROOT_PATH` and `PROJECT_KEY` in [`web/usage.js`](../web/usage.js) to
yours. To keep it silent, leave `PROJECT_KEY` empty.

## For the maintainer

The counts are in PostHog's US cloud, in project 274123, in the account of the repository's owner.

- **See the counts:** sign in at <https://us.posthog.com/project/274123> and open Activity.
- **Is it working?** Open the published page in a browser without the two settings above. "Page opened" must arrive
  within a few minutes. The page drops a failed request without a word, so a wrong key or a blocked address looks
  the same as no visitors.
- **Is the IP address discarded?** In the project's settings, open General and look at "IP data capture
  configuration" ([PostHog's guide](https://posthog.com/docs/privacy/data-collection)).
- **Limits:** the account has 1,000,000 events a month free, shared by all its projects
  ([PostHog's prices](https://posthog.com/pricing)). The use so far is at
  <https://us.posthog.com/organization/billing>. Past that, PostHog charges for each event. With a billing limit it
  [stops taking counts](https://posthog.com/docs/billing/limits-alerts) instead. The page works the same either way.

### Stop the counts, or change the key

If someone abuses the key, start with step 1. To stop only this page's counts, start with step 2.

1. Reset the project token at <https://us.posthog.com/project/274123/settings/project>. The old one
   [stops working at once](https://posthog.com/docs/settings/projects). Until then it works for anyone, because it
   stays in this repository's history.
2. In [`web/usage.js`](../web/usage.js), set `PROJECT_KEY` to the new token, or to `""` to send nothing. Open a pull
   request and merge it.
3. The hourly release publishes it, at about 17 minutes past the hour, once the checks on `main` pass. It waits
   while releases are held. To release sooner, run `gh workflow run release.yml --ref main -f tag=`.
4. See what the live page has:

   ```bash
   curl -fsS https://gitchrisqueen.github.io/ai-ant/simulation/usage.js | grep "const PROJECT_KEY"
   ```

   This must print the new token, or `const PROJECT_KEY = "";`. Browsers may keep the old file for 10 minutes more.
