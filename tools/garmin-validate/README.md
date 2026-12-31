# Garmin Personal API check (phase 1: validate)

A throwaway check that answers what Garmin has not published: does your personal API key work,
does the activity file carry the distance and time samples needed for per-km splits, and how far
back does the date-range endpoint answer. Python 3.9+, standard library only, no installs.

## Run it

1. In Garmin Connect, create a Personal API key (Create Key, accept terms, pick an expiry). It is shown once.
2. Put the key in a private file so it never lands in shell history:

       mkdir -p ~/.config/garmin && read -rs K && printf '%s' "$K" > ~/.config/garmin/personal-api-key && chmod 600 ~/.config/garmin/personal-api-key

   (paste the key after running it, press Enter; nothing is echoed)
3. From this folder:

       python3 validate.py --key-file ~/.config/garmin/personal-api-key

   It makes about 17 requests, 0.6 s apart, and writes `garmin_validate_out/report.txt`.
4. Keep the output private. The report contains activity IDs, dates and training metrics. The same
   folder holds your raw activity list and one FIT file (which contains your GPS track). Review the
   report before sharing it and delete the output folder when you are done.

## Notes
- The key is read from `GARMIN_PERSONAL_API_KEY` or `--key-file`, never from the command line, and is never printed or saved.
- Parameters come from Garmin's Swagger page: the activity list uses `activityType=running`, `start`, `limit`, `sortOrder`, `startDate`, `endDate`; the file download is requested as a ZIP.
- `python3 test_validate.py` runs the self-test against a mock server and a synthetic FIT file. Nothing in it touches Garmin.
- Garmin's terms limit the Personal API to your own data, for personal and non-commercial use.
- If your Python is too old for Garmin's TLS (error TLSV1_ALERT_PROTOCOL_VERSION), the script switches to curl by itself. `--curl` forces it.
