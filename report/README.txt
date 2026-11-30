Project 2 final report, IEEE conference format (IEEEtran), same format as the proposal

Files
  main.tex                 the report (TikZ diagrams and the pgfplots chart are drawn inside it)
  figs/shots/              screenshots of the built page (simulation and observation mode)
  figs/data/               map_slices.csv (plotted in Fig. 9) and map_agreement.json (quoted in Section VI)

Compile on Overleaf: New Project > Upload Project > this zip. Compiler: pdfLaTeX (Menu > Compiler).
Recompile twice so the cross-references resolve. Locally: pdflatex main && pdflatex main
Needs: IEEEtran.cls (built into Overleaf and TeX Live), tikz, pgfplots, booktabs, tabularx,
multirow, listings, xcolor, hyperref, helvet. The reference list is inside main.tex (no .bib file).

Red bracketed text marks what only you can fill in (search main.tex for \fillin):
  - \site at the top: your live Vercel address
  - \reportdate at the top: the submission date
  - abstract and conclusion: one sentence each on the participant results
  - Table "Audience tasks and results": correct answers per task, clarity ratings, first-glance results
  - Table "Peer feedback": F1-F4 and F6 comments, the exact wording of F5, and who asked for less textbook-like visuals
  - Table "Where the build differs": Project 1's Plotly version; confirm the live site and the v1.0.0 tag
  - Table "Milestone gates": dates for the feedback rounds, the hosted link and the rehearsals
  - Fresh clone: run pip install and prepare_data.py --download on your machine and record the result
  - Limitations: try Firefox and Safari
  - AI assistance: your review sentence

The preview PDF sent with this zip was compiled with a stand-in class (the real IEEEtran.cls was not
available offline), so fonts and float positions on Overleaf will differ slightly.
