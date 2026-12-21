CREATE TABLE cups (id TEXT PRIMARY KEY, title TEXT NOT NULL, format INTEGER, phase TEXT, start INTEGER, champion TEXT, ended INTEGER);
CREATE INDEX cups_discover ON cups(phase,start);
CREATE INDEX cups_trophies ON cups(champion,ended) WHERE champion IS NOT NULL;
CREATE TABLE cup_bonus (day INTEGER, pair TEXT, receipt TEXT, PRIMARY KEY(day,pair)) WITHOUT ROWID;
