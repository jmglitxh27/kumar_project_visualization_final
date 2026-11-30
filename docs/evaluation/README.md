# Evaluation kit (proposal Section 5.4)

Drafts for the audience sessions. Nothing here has been run with people yet; fill in the results yourself.

## Before the tasks: first-glance check (views 1, 5 and 9)

Open `index.html#glance-1`, `#glance-5` and `#glance-9`: each shows that one view for ten seconds and then hides it.
Ask: "What was this telling you?" A participant passes a view when their own words give the same takeaway as the
view's headline, with no prompting. Log every miss and the word that confused them. (The headline is part of the view,
as designed; if you want to test the picture without it, cover the headline.)

| View | Headline (the takeaway) |
|---|---|
| 1 | The wanted tone is buried in noise. |
| 5 | The filter is a gate on pitch. |
| 9 | The cutoff must sit between the tones. |

Success: at least 4 of 5 participants pass each of the three views (all three, if only three take part).

## Tasks (about ten minutes, keyboard or mouse)

| Task | Views | Answer key | Success means |
|---|---|---|---|
| T1. Predict, then check: will a 700 Hz low-pass remove an unwanted tone at 1,200 Hz? And one at 540 Hz? | 5, 9 | first yes, second no; expected error 0.1004 and 0.3935 (view 9 side panel) | prediction made before the reveal, then the reason stated |
| T2. Read the gain at 1,200 Hz for the default filter | 5 | about -41 dB (0.9% gets through) | answer within 5 dB |
| T3. A bedside monitor must show the filtered signal as it arrives: which version can it use? | 7 | the real-time (forward only) one, because zero-phase needs future samples | correct choice and reason |
| T4. Unwanted tone 100 Hz above the wanted one: can any cutoff bring the expected error below 0.15? | 9 | no; the best is about 0.25 near 525 Hz | correct answer and a click on the right region |
| T5. In observation mode (Real heartbeat), what is the error number measured against? | 8 | the recorded reference record, not the patient's true heartbeat | correct statement |

## After the tasks

Project 1's five-question form, word for word (copy the exact wording from your Project 1 package; the proposal
summarises it as): explain the two peaks in view 3; save the easy case and describe the change in view 5 under the
difficult case; explain why a 200 Hz cutoff also loses the clean target; rate clarity from 1 to 5; name a confusing
label or step. Then a 1-to-5 clarity rating for each of the nine views.

Record counts only, in `results_template.csv`. A task missed by two or more participants triggers a revision of the
views it uses; log each change with a before and after screenshot in `change_log.md`.
