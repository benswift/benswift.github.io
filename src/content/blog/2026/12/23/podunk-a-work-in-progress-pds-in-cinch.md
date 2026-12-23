---
title: "podunk: a work-in-progress PDS in Cinch"
description:
  "podunk is a single-user atproto PDS written in Cinch, a new programming
  language. It's at version 0.1.1 and not ready to rely on."
tags: [atproto, ai, dev]
---

In the age of agentic coding, a to-do app is too simple a test for a new model,
programming language or toolkit. I'm increasingly fond of using a
[PDS](https://atproto.com/guides/glossary#pds) instead (the Personal Data Server
which hosts your account and data on [atproto](https://atproto.com)). It takes a
fair bit of fiddly crypto, encoding and data structure work, and there's a spec
and a set of official test fixtures to check the result against.

I saw [Cinch](https://cinch.systems/) on Hacker News the other day and used it
to build [podunk](https://github.com/benswift/podunk), a single-user PDS. Cinch
is a strict functional systems language with dependent and refinement types, and
as far as I know this is the first PDS written in it. You can log in with the
official TypeScript client and publish a post with an image. It passes 814 of
the 815 official
[interop test cases](https://github.com/bluesky-social/atproto-interop-tests),
and the remaining one looks like a mismatch between the test and the spec.

Other people are using PDSes this way too.
[diamondback](https://github.com/haileyok/diamondback), by
[hailey.at](https://bsky.app/profile/hailey.at), is written by Claude agents in
another new language, Rattle. It predates podunk and is much further along, with
a machine-checked proof of memory safety. And when the
[Blood](https://github.com/anomalyco/blood) language came up on Bluesky this
week, someone asked
["so who's gonna write a pds in blood huh?"](https://bsky.app/profile/zzstoatzz.io/post/3n5bz367uws2j)

podunk is at version 0.1.1, and it isn't ready to host a real account yet. I've
only run it in isolation with throwaway accounts, and nobody has independently
reviewed the crypto. It handles one request at a time, it's only been run on
x86-64 Linux, and you have to build it from source with a specific revision of
Cinch.

It was written by coding agents with a bit of steering from me. I have some
experience with language design and compilers, but I hadn't built anything with
dependent types or written a PDS from scratch before, so I don't know whether
it's all been done in the best way. (If you're using these tools and not pushing
the limits of what you've done before, you're probably not being ambitious
enough.) The agents can't quite one-shot a project like this, but with that
steering they can build what would otherwise have been a sophisticated
engineering effort. To what extent is it ok to not understand all the details? I
think we're all still trying to figure that out.

As for Cinch itself, here are some reflections from an old lisper. I really like
kebab-case, and it's nice to have it in a systems language. The maximalist
approach of doing everything in the one language, including
[array programming and GPU stuff](https://cinch.systems/documentation/), seems
like a good bet going forward, and it should let the formal methods side make
the most of the information the compiler gleans along the way anyway. I'm used
to macros which take code in and spit code out, so treating the compiler as a
database you can query at compile time seems like a clever idea, although I need
to play with it more before I see the real strengths and weaknesses. I do think
it's cool that people are exploring this space.

I hope to keep working on it, and the code is
[on GitHub](https://github.com/benswift/podunk).
