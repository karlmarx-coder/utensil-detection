# Utensil Lab

This Node.js 24 project adapts the course Object Detection Lab Kit. Keep LICENSE.txt and notices under public/vendor. The browser uses the bundled ONNX Runtime Web and Supabase JS 2.120.1. Source changes include the authenticated workspace, local account database, Supabase profile and role handling, session reuse, camera and batch workflows, timing, summaries, reports and feedback. Credit assistance in accordance with your course requirements.

## 1. Run on your computer

Follow START_HERE.txt one directory up. From the site folder run node local.cjs or npm.cmd start. All browser dependencies are bundled. No npm install is needed for local use. Go to http://localhost:3000 using the same address each time. Double-clicking index.html cannot start the server.

With both Supabase variables absent, the local server binds to 127.0.0.1 and creates .local/utensils.sqlite. The first account registered in this database becomes administrator. Register only on your own trusted computer. The password store uses salted scrypt hashes. Local sessions use a random cookie and expire in 24 hours. Logout deletes the session. No email verification or password recovery service is configured locally. The operating system account controls access to the database file. Keep it private.

## 2. Understand your source

| File | What to demonstrate |
| --- | --- |
| local.cjs and database/local.cjs | Local server, sessions, password checks, record ownership, administrator permissions |
| api/config.js and api/models.js | Browser configuration and model registry on Node and Vercel |
| public/index.html and style.css | Login, registration and responsive menu |
| public/backend.js | Local requests or Supabase Auth, table queries and role functions |
| public/workbench.js | Session, routing, dashboard, search, CSV, print report, charts and feedback |
| public/capture.js | Single and batch uploads, video loop, resizing, box drawing, result saving |
| public/detector.js | Letterbox to 320 × 320, normalized RGB, model run, coordinate mapping and overlapping box suppression |
| database/schema.sql | Supabase tables, user trigger, role functions and row-level access rules |
| public/metrics.json | Dataset information and measured evaluation fields |

Profiles own many runs. Each run has a model ID, source filename, input mode, confidence threshold, inference time, boxes, class counts and a generated object total. Feedback references both the run and owner. Users see their own saved runs. Administrators can list profiles, read feedback, change another active account's role and pause or restore regular users. Admin status does not grant access to other users' run histories. Permissions are checked in the local server or Supabase database. Reload after role changes.

Only metadata and results are saved. Download the annotated PNG before leaving the result. Uploads are limited to 12 images in a batch, 10 MiB and 40 megapixels each. Box coordinates refer to the preview canvas, whose longer edge is at most 1,600 px. Inference time covers the model run, excluding the download, preprocessing, drawing and database insert. Analytics count each saved run, including repeated uploads. Class filters in History match actual detected objects. The analytics class selector selects runs for that target, including zero detections. The daily graph shows days with saved runs in local time.

This is a classroom application. The browser reports results, so users could alter client-reported measurements. The app loads personal history in memory. Use a small course dataset. Public static assets include exported weights. Login gates the workspace and database access. Publish only code and assets you may share.

## 3. Set up Supabase for deployment

1. Create your own Supabase project. In SQL Editor, run database/schema.sql once in a fresh project. If you previously ran the earlier Utensil_Web schema in that project, back it up and run only database/upgrade.sql once. The new schema already includes the upgrade. An unrelated schema needs separate review.
2. Enable Email authentication. Keep confirmation enabled for the public app. For the local Supabase test configure the site URL and permitted redirect URL for http://localhost:3000. Update these for your deployed HTTPS address before the public demonstration.
3. In the site folder run Copy-Item .env.example .env.local if the destination does not yet exist. Edit .env.local and set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY using your project's URL and publishable key beginning with sb_publishable_. Both values are sent to the browser. Never enter service-role keys or secrets. Restart Node.
4. Register again in this mode, confirm your email if prompted and sign in. Your SQLite accounts and detections stay on your computer. Cloud registration always creates a regular account.
5. In Supabase Authentication > Users, copy the UUID of your own verified account. In SQL Editor, replace the placeholder and run this command separately.

       update public.profiles set role='admin' where id='YOUR-ADMIN-ACCOUNT-UUID';

6. Refresh the website and verify that Admin appears. Test another confirmed account as a regular user. Use separate browser profiles if testing both at once. Confirm that private history, feedback visibility and role changes work as intended. The role is stored in profiles. User-provided registration metadata cannot assign a role.

## 4. Prepare genuine performance results

The supplied counts come from your dataset summary. Each model uses the same 1,544 training and 237 validation files. Empty target labels are background examples. Count the shared images once. The initial test split contains zero images. The fork validation split contains only 11 positive images and 12 boxes.

1. Collect independent images with varied lighting, distances, negatives and mixed objects. Check for overlap with train and validation, including near-duplicates. Annotate every object. Prepare the appropriate one-class test labels for each model and verify samples. Keep a record of the actual source, version and annotation work.
2. Evaluate the exact saved checkpoints on the labeled test split and retain the commands, settings, raw metrics and confusion matrices. Document whether the evaluated artifact was PyTorch or ONNX. Record precision and recall at the same operating point before computing F1 = 2PR / (P + R) where defined.
3. Fill in public/metrics.json under m1, m2 and m3 with measured fractions from 0 to 1 for precision, recall, f1, map50 and map50_95. Set test_images and evaluation to the actual test count and evaluation description. Update dataset with the verified original source and version. Store each real matrix under public/evaluation and put its path such as /evaluation/m1.png in matrix. Leave unknown scores null. A neutral-input export check and live confidence scores cannot establish accuracy.
4. Match models.json, export_report.json, weights and reported results before release. Archive each model version with its own evidence to avoid mixing historical runs.

## 5. GitHub and Vercel

1. Use the site folder as your web repository root after setup. Verify models.json lists three models and public/models has the three real ONNX files. Leave the vendor runtime, notices and database scripts in place. Save the Python scripts, dataset and .pt evidence separately for submission. Keep .env.local, .local, account databases, keys and private records out of Git and all shared archives.
2. Create a GitHub repository you can share with your instructor. Set the repo constant in public/workbench.js to its full HTTPS URL for the source link. In the site folder use git init, git add ., then git status. Inspect the staged list before committing. Commit your real changes throughout development. Connect your remote and push the main branch. Test access and comply with the course kit license.
3. Import the GitHub repository into Vercel. Use the Other preset with output public and the site folder as root if you committed a parent directory. No build step is needed. Set the two Supabase variables for the deployment environment. Deploy. The deployed configuration endpoint needs Supabase and has no SQLite fallback.
4. Test the public address, confirmation redirects, /api/models, real image inference, camera permission and persistence on a second device. Capture the deployment and commit evidence. Record your own setup and demonstration. Never display sensitive credentials while recording.

## 6. Demonstration checklist

Record expected result, actual result, pass or fail, date, build, device and screenshot for each test you personally perform. Use your official template.

- Register two users. Test invalid email, wrong password, duplicate registration and Logout. Check that a logged-out user cannot open a private section.
- Demonstrate the administrator menu, role changes, paused access and a normal user's inability to manage accounts. Test user isolation with distinct saved records.
- Select all three models in turn. Run single, batch and camera input. Compare the originals with the drawn boxes, inspect labels, confidence, counts and time. Test one negative image, an unsupported file and denied camera permission.
- Save results and restart the application. Check History, filters, CSV, print to PDF, PNG, feedback and Admin. Reconcile Dashboard and Analytics with the saved records.
- Compare Performance and Model Info with your real evaluation, annotations and training logs. Test narrow and desktop layouts. Repeat on the deployed URL.
- The three specialized models were derived from one shared utensil dataset. Describe this accurately and verify the instructor accepts that approach for the three previously developed models requirement.
