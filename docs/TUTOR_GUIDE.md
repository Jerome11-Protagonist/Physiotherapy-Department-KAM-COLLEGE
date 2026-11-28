# Tutor User Guide — Physiotherapy CA Web System

## Workflow at a Glance
`[1. Enrol Roster] ──► [2. Parse & Preview Quiz] ──► [3. Grade & Release] ──► [4. CA Gradebook & Export]`

---

## 1. Enrolling Students & Setting Accommodations
1. Open the **Roster** tab for your assigned module.
2. Paste student emails or registration numbers (or click **Upload CSV**) and click **Enrol in Module**.
3. To enable **Accommodation Mode** for a student with verified needs, click **Accommodation OFF → ON** on their row. This grants `1.5×` timer extension, permits zoom/screen-reader usage, and records the change in the audit log.
4. You can also reset forgotten passwords for students in your own modules directly from the Roster tab.

## 2. Building the Question Bank & Uploading Word (.docx) Sets
1. Open **Question Bank**.
2. Upload a `.docx` file or paste formatted questions following the department convention:
   ```
   Q1. Which muscle flexes the elbow?
   A) Biceps brachii
   B) Triceps brachii
   C) Deltoid
   D) Brachialis
   ANSWER: A
   TYPE: MCQ
   EXPLANATION: Primary elbow flexor in supination.
   ```
3. Supported types: `MCQ`, `TRUE_FALSE` (`ANSWER: TRUE`), `MULTI_ANSWER` (`ANSWER: A,C,D`), `FILL_BLANK` (`ANSWER: patella | kneecap` with optional Levenshtein ≤ 1 typo tolerance).
4. Unparsed lines are highlighted with line numbers and reasons. For messy documents, click **Smart Parse with Gemini** — all parsed output opens in the mandatory **Tutor Review** screen before saving.

## 3. Authoring & Previewing Assessments
1. Open **Assessments**, choose **Quiz**, **Test**, **Assignment**, or **Practical**, and configure:
   - **Quizzes/Tests:** Access code, open/close window, timer, grace minutes, shuffle/random draw, attempt limit, and answer review policy. Watch the **Live Student Preview** on the right.
   - **Assignments:** Late policy (`Hard cutoff`, `Late penalty -%/day`, or `Flag LATE only`) and reusable Rubric Template.
   - **Practicals (OSCE):** Choose Video Upload (100 MB MP4/MOV limit), Tutor Observation Form, or OSCE Station Checklist.

## 4. Grading, Gradebook, Analytics & Exports
- **Grading Queue:** Score submissions using rubrics, OSCE checklists, or single marks; release individually or click **Bulk Release Held Grades**.
- **Gradebook:** Switch CA calculation between **Weighted (100%)**, **Simple Average**, or **Manual**. Click any student for full attempt & integrity logs, apply a CA override (reason required), and export **CSV** or **Printable PDF Mark Sheet**.
- **Analytics:** Inspect score distributions and Item Analysis flags (`Too Easy >90%`, `Too Hard <30%`, `Possibly Ambiguous`) with one-click navigation back to the Question Bank.
