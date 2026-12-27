# @devbox/daemon

## 0.3.0

### Minor Changes

- 146f789: Databases are backed up each night, once root names a repository in `/etc/devbox/backup/env`, as the folders of projects are. devboxd dumps what each project keeps in a database with `pg_dump`, which blocks nobody who uses it. A project that cannot be dumped takes nothing from the others. devboxd keeps every dump of the last two days, then 7 daily, 4 weekly and 6 monthly ones of each project.

  A dump is restored into a new database, and nothing that runs is changed. The new one may be of a newer major version, so this is also how a database moves from PostgreSQL 18 to 19.

  The new op `backup-database` lets a hub ask for a dump now and for a restore. Add it to `--ops` to allow it. The nightly dumps need no op. Root can also run `devboxd backup database run <name>` and `devboxd backup database fetch <name> <folder>`. Where the repository has dumps of a project that this database never held, `run <name> --accept <project>` says to go on from what it has now.

## 0.2.0

### Minor Changes

- a536c9b: A project can be connected to a database. devboxd gives it a login and a database of its own on that server, joins the server to the project's network, and writes the address to the project's env file as `DATABASE_URL`, or under a name you choose. The hub never sees the password. A name the project already sets is written over only when the hub says so.

  A disconnected project loses the database at once, and what it stored stays. A project or a database that is connected cannot be removed until you disconnect them. This is part of the op `database`, so a machine that allows it already also allows this.

- 66f4dbe: devboxd backs up the folders a project keeps, each night, to an encrypted restic repository you name in `/etc/devbox/backup/env`. `devboxd backup run`, `verify` and `restore` do it by hand, and `backup-project` in `--ops` lets the hub start one. It needs `restic` and `sqlite3` on the machine.
- 5ca2046: A project can come from a private repo, which the machine reads with a deploy key of the project's own. It can deploy each push by itself, without a webhook. Up to 5 of its folders can outlive a release, each in a docker volume. Its secrets can be written from the hub's page, sealed so that only the machine opens them, once `project-secret` is in `--ops`.
- 3b7587a: About once a minute devboxd asks each project's live release for its health path. It tells the hub when a project stops answering and when it answers again, and keeps 30 days of what it found.
- 97254c1: devboxd runs PostgreSQL databases, 18 or 19, each in one container with a volume of its own. The new ops `database` and `remove-database` make one, bring it to the newest image of its version, and take it off again. A machine does neither until you name them in `devboxd enroll --ops`.

  An update that does not work starts the image from before again, on the same data. A removed database leaves its volume, and a new one of the same name and version opens it again.

  No backup is made of a database yet.

- e7e05be: devboxd runs projects. Give a machine a public repo with a Dockerfile, or an image, and devboxd builds it, checks that it answers, and moves its domains over to it with Caddy. A release that fails its check never gets a visitor, and the one before stays ready for a rollback. It needs docker on the machine, and `project`, `remove-project`, `deploy` and `project-log` in `--ops`.

### Patch Changes

- bd52fe8: devboxd takes a signed request for the whole minute after it handed out its nonce, however many other nonces it handed out since and whether or not the machine's clock was set.
- 2f33bb0: A line of a private key printed in colour stays hidden in a run's log while it is still being written. Before, a read could show the line when the log ended just then in the middle of the code that turns the colour off. A run's lines also keep their first letter after the code that puts the cursor back, which apt prints beside its progress bar. A secret was shown when that letter was part of its name.
- a48027f: An `enroll` and a leave that arrive together no longer undo each other. The second one changes nothing and says so, and works when you run it again.
- 8fa472d: A token at the end of a log's last line stays hidden while a run is still writing it. Before, a read at that moment could show up to its first fifteen characters after the prefix that tells what it is, and so could the log of a run that was stopped there.
- 28c94c6: The time a machine says its hub takes to answer is right also when devboxd sends two reports close together, as it does when the workspace's agent comes or goes.
- 91ad6eb: devboxd closes the workspace agent's connection when 100 requests on it have no answer and one more comes, and says so where the hub shows what is missing. Before, it kept every request for an agent that had stopped reading, with no limit on the memory they took.
- a731f3a: devboxd notices within 10 s when the workspace's agent has sent nothing for three minutes, and tells the hub then and as soon as the agent is back. Before, an agent that hung with its connection open still counted as connected when `enroll` looked, and the hub took up to a minute to show it was back.
- 8d639f8: A leave no longer deletes the join token an `enroll` that stopped halfway saved for another hub, so the same command still finishes without a new code.
- a8d39cd: When devboxd reaches the hub again, it sends the latest of what the workspace's agent said, also when the agent came and went while the hub could not be reached. Before, that could be lost, and the hub showed the workspace as it was before.
- da07908: A private key stays hidden when a read of a log or a journal starts inside it, however long the key is and before its last line comes. Before, a read more than 16 KiB into a key, or of a journal's last lines while a service was still printing one, could show some of its lines.
- 8c322c4: devboxd tells the hub which version of t3os a machine has, beside the Ubuntu under it.
- 5aa1413: A project whose last deploy was given up, because its release kept exiting, starts its live release again when that container is gone. Until now it stayed down until the next deploy, or until devboxd started again. The hub also hears that it runs as soon as it does, and not half a minute later.
- 70d94c5: A machine is back on its hub within about three minutes when the network loses its connection without closing it, as after a network change. Before, devboxd went on sending into the dead connection, and the hub showed the machine as offline until the system gave up on it or its link was restarted.
- ec749ad: A project's deploy or removal ends also while another program holds port 80, and a site that Caddy did not take no longer sends visitors to the release that failed. A push that was not deployed says why. An empty secret is refused, where it used to wipe the one the project had. A project whose record was lost no longer runs an old image as its first release. A backup waits for a repository in use, leaves out a live database whatever is in its name, and is kept apart from the backups of a project with a name like its own. A restore brings in nothing through a link.
- 010f120: A machine is back on its hub within a second when its connection drops while it does what the hub asked. Before, it waited for that to end, which took up to 28 s for a pairing link, and the hub showed it as offline until then.
- c35750d: A line about the workspace's agent waits a full minute before devboxd logs it again.
- 339543a: A machine that moves from its spoke to devboxd, or leaves its hub, also forgets the record of the code its join token came from.
- c90c0f0: The workspace's side keeps reaching the hub when the machine's clock is set. Before, a clock set back an hour could hold what the agent sends for an hour, close the agent's connection for sending too soon, and show an agent that had stopped as one still sending.
- 05cd3df: A connection that held for a minute is dialed again within a second when it drops, also when the machine's clock was set back while it was open. Before, devboxd could wait up to five minutes to dial the hub again, and the workspace's agent up to 15 s to dial devboxd.
- d47ec88: devboxd goes on reporting when the machine's clock is set back. Before, a clock set back between a report and the hub's answer to it, as time sync does just after a boot, stopped the reports for as long as the socket stayed open, and the hub showed the machine as offline.
- ff6ed27: A command devboxd stops because it took too long now counts as one that failed. `docker run` and `docker exec` exit with 0 when they are stopped, so devboxd took them for commands that had finished.

## 0.1.0

devboxd is the daemon a machine runs as root. It answers the hub and takes the actions a hub it trusts signs.
