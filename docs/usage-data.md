# What the published page counts

The page at <https://gitchrisqueen.github.io/ai-ant/> counts a few actions and errors. The goal is to see what
people use and what breaks. There are no cookies, no recordings and no visitor IDs, and nothing is stored in your
browser for this. The code is [`web/usage.js`](../web/usage.js). No analytics library is loaded.

## The list

| Name | Says | Sent with it |
|---|---|---|
| page opened | the home page, the simulation or the Arena | `page` |
| colony watched | the simulation was open and running for a minute | nothing more |
| setting changed | which setting, never its value | `setting` |
| tool used | which field tool | `tool` |
| nest opened | flat or 3D | `view` |
| match run | shipped or pasted setups, and whether it ended | `setups`, `ended` |
| standings opened | nothing more | nothing more |
| entry guide opened | nothing more | nothing more |
| frame rate | the middle frame rate over 30 seconds, and phone, tablet or desktop | `fps`, `device`, `quality`, `three_d` |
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
and your browser's usual request headers when a request arrives. The project is set to discard the IP address.

## How to stop it

Turn on [Global Privacy Control](https://globalprivacycontrol.org) or "Do Not Track" in your browser. Then nothing
is sent. A content blocker that blocks PostHog works too.

## A fork or a local copy

Only the address above sends. A local copy, a fork on another address and the single-file build send nothing. To
count on your own site, change `HOST`, `ROOT_PATH` and `PROJECT_KEY` in [`web/usage.js`](../web/usage.js) to
yours. To keep it silent, leave `PROJECT_KEY` empty.
