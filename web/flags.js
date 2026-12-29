// Launch flag: whether the page offers the downloadable AI models.
//
// This file is what a local run of web/ uses, so it says true. web/build-site.mjs rewrites it in
// build/: false unless whoever builds sets AI_ANT_AI_MODELS=1. Turn it on for the public build only
// once a model passes the sensible-answer test on a real graphics card and beats random choices.
export const AI_MODELS = true;
