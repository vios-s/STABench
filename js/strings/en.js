// English strings for the page shell. Keys match data-i18n / data-i18n-html /
// data-i18n-attr in index.html. Module captions live in each js/viz/<name>.js.
// Copy rules (docs/brief.md §2): British English, sentence case, no dashes as
// sentence punctuation, no exclamation marks; heading <= 12 words, body <= 2
// short sentences. Headings hold ONE <em class="accent"> phrase.
export default {
  'meta.title': 'STABench | Benchmarking vision-language models for surgical action anticipation',
  'meta.description': 'STABench tests whether AI models that read images and text can name a surgeon’s next actions. 15 models, 7,120 questions from two kinds of operation: none clearly beat the simple rule ‘repeat the last step’.',
  'meta.ogTitle': 'STABench: can AI tell what a surgeon will do next?',
  'meta.ogImageAlt': 'STABench: the headline “Can AI tell what a surgeon will do next?” beside a pixel-art robot, with the line “15 vision-language models · 7,120 examples · arXiv 2612.24762”',

  'a11y.skip': 'Skip to content',

  'nav.label': 'Primary',
  'nav.home': 'STABench, back to top',
  'nav.top': 'Overview',
  'nav.test': 'The test',
  'nav.findings': 'Findings',
  'nav.next': 'What next',
  'nav.team': 'Team',
  'nav.menuOpen': 'Open menu',
  'nav.menuClose': 'Close menu',
  'nav.langLabel': 'Language: English. Switch to Simplified Chinese',

  'motion.reduce': 'Reduce motion',
  'theme.light': 'Light theme', // toggle label; aria-pressed carries the state

  // Phone step strip under a figure (js/flow-steps.js)
  'flow.prev': 'Previous step',
  'flow.next': 'Next step',
  'flow.step': 'Step {n} of {count}',

  'rail.label': 'Panels',
  'rail.goTo': 'Go to',
  'panel.top': 'Overview',
  'panel.why': 'Why it matters',
  'panel.triplet': 'The unit',
  'panel.task': 'The test',
  'panel.benchmark': 'What is inside',
  'panel.scoring': 'Marking',
  'panel.results': 'Finding 1',
  'panel.risk': 'Finding 2',
  'panel.history': 'Finding 3',
  'panel.perception': 'Finding 4',
  'panel.improve': 'What helps',
  'panel.next': 'What next',
  'panel.team': 'Team',
  'panel.references': 'References',

  'common.inFull': 'In full',

  'cta.paper': 'Read the paper',
  'cta.paperAria': 'Read the paper on arXiv (opens in a new tab)',
  'cta.code': 'Code and data',
  'cta.codeAria': 'Code and data on GitHub (opens in a new tab)',

  'hero.eyebrow': 'arXiv 2612.24762 · December 2026',
  'hero.title': 'Can AI tell what a surgeon will do <em class="accent">next</em>?',
  'hero.sub': 'STABench is a test for vision-language models (VLMs), AI that reads images and text. We asked 15 of them to name the next actions in an operation; none clearly beat the simple rule ‘repeat the last step’.',
  'hero.paperLabel': 'Paper',
  'hero.byline': 'Feng Chen, Konstantinos Vilouras, Justicia Kyeremeh, Yuyang Xue and <a href="#team">12 co-authors</a> · University of Edinburgh, University of Cambridge, University of Strathclyde',
  'hero.summary': 'Illustration: an operating theatre and the latest video frames from an operation, followed by a tile marked “next ?”. Every few seconds the question mark turns into an example action: grasper, retract, gallbladder.',
  'hero.hint': 'Scroll or press ↓',
  'hero.scroll': 'Scroll',

  'why.eyebrow': 'Why it matters',
  'why.heading': 'Knowing the next step lets the team <em class="accent">get ready</em>',
  'why.body': 'Most surgical AI describes what is happening now. An assistant that knows what comes next could help before it happens.',
  'why.full': 'Surgical action anticipation: predicting which actions are likely to occur next, from the preceding video and workflow.',
  'why.summary': 'Illustration of the paper’s example from gallbladder removal. Now the surgeon is freeing the cystic duct. If clipping comes next, the scrub nurse could have the clip applier ready. If cutting comes next while no clip is on, an assistant could raise a warning.',

  'triplet.eyebrow': 'The unit',
  'triplet.heading': 'Every action is three words: <em class="accent">tool, verb, target</em>',
  'triplet.body': 'Researchers call this an action triplet. Several tools work at once, so one moment of surgery is a set of triplets.',
  'triplet.summary': 'An action is written as tool, verb and target, for example grasper, retract, gallbladder. With two tools at work, one moment is a set of two actions. In gallbladder removal 55.3% of answers contain more than one action (1.63 on average, at most 3); in prostate removal 91.3% (2.54 on average, at most 5).',

  'task.eyebrow': 'The test',
  'task.heading': 'The test: read the past, <em class="accent">name the next step</em>',
  'task.body': 'Each question gives the model a short log of recent steps and the last few video frames. It must answer with the complete set of actions that comes next.',
  'task.summary': 'Illustration of the test. An operation is a chain of steps on a timeline. The model receives the actions of the 4 most recent steps as text and the last 8 video frames (for gallbladder removal also the current phase), reads both, and must list every action of the next step, which is then compared with what the surgeon really did.',
  'task.chip1': '8 frames',
  'task.chip2': '4 past steps',
  'task.chip3': 'answer: up to 3 actions (LC) or 5 (RARP)',

  'benchmark.eyebrow': 'What is inside',
  'benchmark.heading': '7,120 questions, 15 AI models, <em class="accent">3 simple rules</em>',
  'benchmark.body': 'The questions come from two public collections of operation videos. Simple rules that never look at the video set the bar to beat.',
  'benchmark.summary': 'Gallbladder removal: 4,193 questions from 50 videos (CholecT50). Prostate removal: 2,927 questions from 21 videos (ProstaTD v2). 15 AI models: 5 commercial general-purpose, 6 open general-purpose, 4 open medical. 3 simple rules: Random, CopyLast (repeat the last step) and History-frequency.',

  'scoring.eyebrow': 'Marking',
  'scoring.heading': 'Three ways to <em class="accent">mark an answer</em>',
  'scoring.body': 'An answer can be fully right, partly right or wrong. The main score gives partial credit for every correct action.',
  'scoring.summary': 'Illustration of one worked example. The true next step is grasper retract gallbladder and hook dissect cystic duct; the answer is grasper retract gallbladder and hook dissect gallbladder. At least one action is right, so AnyHit counts it. The second action has the wrong target, so ExactAcc does not. MicroF1 gives partial credit: 0.5 for this example, on a scale from 0 to 1.',

  'results.eyebrow': 'Finding 1',
  'results.heading': 'No model beat <em class="accent">repeat the last step</em>',
  'results.body': 'The best models tie with the rule within the margin of error; most fall well below it. They often get one action right but rarely the whole answer.',
  'results.full': 'MicroF1 on LC / RARP: CopyLast 0.564 / 0.610; best VLM (Gemini 3.6 Flash) 0.550 / 0.598; GPT-5.6 Terra 0.600 on RARP. Differences from CopyLast are within the 95% bootstrap interval (Table S6).',
  'results.summary': 'Scores (MicroF1, 0 to 1) for gallbladder removal: Random 0.018; the best of 15 AI models, Gemini 3.6 Flash, 0.550; the rule ‘repeat the last step’ 0.564; History-frequency 0.574. For prostate removal the rule scores 0.610, GPT-5.6 Terra 0.600 and Gemini 3.6 Flash 0.598. No model is above the rule. Gemini 3.6 Flash gets at least one action right in 72.9% and 81.8% of questions but the whole answer in only 21.7% and 21.5% (the rule: 23.6% and 20.4%).',

  'risk.eyebrow': 'Finding 2',
  'risk.heading': 'Many mistakes involve <em class="accent">the riskiest actions</em>',
  'risk.body': 'A doctor sorted the actions of gallbladder removal by how dangerous a mistake would be. The models’ wrong guesses land on the dangerous ones more often than the rule’s do.',
  'risk.full': 'Tier A: irreversible actions on critical structures (12 triplet classes; 4.9% of the 6,829 true next triplets). Tier B: dissection or energy close to critical structures (13; 9.8%). Tier C: cutting or energy on non-target tissue (6; 1.0%). Low risk: all others (59; 84.3%).',
  'risk.summary': 'In gallbladder removal, 4.9% of the true next actions are tier A (irreversible, on a critical structure) and 9.8% tier B. Among the wrong guesses of the rule ‘repeat the last step’, 8.7% are tier A and 12.8% tier B; 13 of 15 models have a larger high-risk share. Of 250 tier A actions about to begin, the rule foresaw 8.8% and GPT-5.6 Luna 34.8%, but when a model predicts a tier A action it is right at most 27.4% of the time.',

  'history.eyebrow': 'Finding 3',
  'history.heading': 'Models mostly <em class="accent">repeat the recent past</em>',
  'history.body': 'Most of what happens next has already happened in the last few steps, and that is what models get right. New actions are mostly missed.',
  'history.summary': '71% (gallbladder) and 78% (prostate) of the next actions already appear in the 4 logged steps. Gemini 3.6 Flash finds 71.1% and 68.0% of these repeats but only 15.2% and 8.1% of new actions. Without the log, scores collapse (InternVL3.5-8B 0.510 to 0.056; Qwen3.5-27B 0.500 to 0.125). Without the video little changes (InternVL3.5-8B 0.474), and Qwen3.5-27B even rises to 0.613.',

  'perception.eyebrow': 'Finding 4',
  'perception.heading': 'The weak point is <em class="accent">seeing the video</em>',
  'perception.body': 'We swapped the video frames for text. A model’s own description of the frames made it worse; a correct description made every model better.',
  'perception.summary': 'On prostate removal, with 8 frames Qwen3.5-27B scores 0.500 and Gemini 3.6 Flash 0.598, below the rule’s 0.610. With the model’s own description of the frames they drop to 0.264 and 0.499. With a correct description of the actions in the frames they rise to 0.691 and 0.684, above the rule.',

  'improve.eyebrow': 'What helps',
  'improve.heading': '<em class="accent">Training on surgery</em> helps most; thinking longer barely does',
  'improve.body': 'We tried three ways to improve one open model, Qwen3.5-27B. Only extra training on surgical examples lifted it above both simple rules.',
  'improve.summary': 'Qwen3.5-27B scores 0.482 (gallbladder) and 0.500 (prostate). Letting it reason step by step gives 0.501 and 0.408. Three worked examples in the prompt give at best 0.554 and 0.633. Extra training on surgical examples gives 0.647 and 0.684, above the rule’s 0.564 and 0.610, with the whole answer right in 35.0% and 32.1% of questions (the rule: 23.6% and 20.4%).',

  'next.eyebrow': 'What next',
  'next.heading': 'What reliable anticipation <em class="accent">still needs</em>',
  'next.s1.name': 'See the operation accurately',
  'next.s1.text': 'Models must recognise the ongoing actions in the video itself.',
  'next.s2.name': 'Know how each operation unfolds',
  'next.s2.text': 'They need procedure knowledge, learned from more annotated surgical video, especially where the workflow changes.',
  'next.s3.name': 'Always compare with simple rules',
  'next.s3.text': 'Report ‘repeat the last step’ beside every model, check clinical risk, and validate in prospective clinical studies before any use.',
  'next.limitsLabel': 'Limits of this study',
  'next.limits': 'Two procedures, one public dataset each; one reference answer per question; evaluated offline.',

  'team.eyebrow': 'The team',
  'team.heading': 'Authors and affiliations',
  'team.corr': 'Corresponding author',
  'team.affLabel': 'Affiliation',
  'team.ack': 'This study was funded by the UK Research and Innovation (UKRI) Engineering and Physical Sciences Research Council (EPSRC) through Real-time Digital Twin Assisted Surgery (grant no. EP/X033686/1) and CHAI-EPSRC Causality in Healthcare AI Hub (grant no. EP/Y028856/1).',
  'team.citeLabel': 'Cite this work',
  'team.copy': 'Copy',
  'team.copied': 'Copied',
  'team.copyAria': 'Copy the citation',

  'refs.eyebrow': 'Sources',
  'refs.heading': 'References',
  'refs.k1': 'The paper',
  'refs.k2': 'Gallbladder removal videos (CholecT50)',
  'refs.k3': 'Prostate removal videos (ProstaTD v2)',
  'refs.k4': 'Code and data',
  'refs.frames': 'The video frames on this page come from CholecT50 (licence CC BY-NC-SA 4.0).',

  'footer.line': 'STABench · <a class="link" href="https://vios.science" target="_blank" rel="noopener">VIOS lab</a>, School of Engineering, University of Edinburgh',
  'footer.funding': 'Funded by UKRI EPSRC (EP/X033686/1 and EP/Y028856/1).',
  'footer.top': 'Back to top',
};
