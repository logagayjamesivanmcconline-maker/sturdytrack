# Contributing to StudyTrack

This is our group's working agreement for using Git and GitHub.

## 1. Branches

| Branch | Purpose |
|---|---|
| `main` | Always works. This is what we demo and submit. Nobody commits to it directly. |
| `develop` *(optional)* | Where finished features meet before going to `main`. |
| `feature/<short-name>` | A new feature, for example `feature/grade-export` |
| `fix/<short-name>` | A bug fix, for example `fix/login-error-message` |
| `docs/<short-name>` | Documentation only, for example `docs/api-examples` |

## 2. Daily workflow

```bash
git checkout main
git pull                          # get the latest work of the group
git checkout -b feature/my-task   # make your own branch
# ... write code, test it ...
git add <files>                   # or use the "+" buttons in VS Code Source Control
git commit -m "feat(api): add grade export endpoint"
git push -u origin feature/my-task
```

Then open a **Pull Request** on GitHub, ask a teammate to review it, and merge it into `main` after the CI check is green.

## 3. Commit messages

Format: `type(area): short sentence in present tense`

| Type | Use it for |
|---|---|
| `feat` | a new feature |
| `fix` | a bug fix |
| `docs` | documentation |
| `test` | tests |
| `chore` | setup and tools |
| `refactor` | cleaning code without changing what it does |

Areas: `api`, `ui`, `db`, `ide`, `ci`. Examples: `fix(ui): show 2 decimals in semester grade`, `feat(db): add submissions table`.

## 4. Rules

- Pull before you start working, and push when you finish.
- One small task per branch. Small pull requests are easier to review.
- Never commit `.env`, passwords or `node_modules/`. Use `.env.example` for settings.
- Run `npm test` before you open a pull request.
- If the database or the API changes, update `database/` and `docs/` in the same pull request.

## 5. Run the project

See [README.md](README.md). In short: run `database/studytrack_full_setup.sql` in MySQL, copy `.env.example` to `.env`, then `npm install` and `npm start`.
