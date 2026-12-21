---- MODULE Bout ----
EXTENDS Naturals, FiniteSets
CONSTANT Limit
VARIABLES epoch, revision, winner, pending, live, applied, invalid, step
\* One bout. Each move changes the assignment, even when returning to piste 1.
\* A proposal carries the assignment and result revision at load, plus the
\* winner in draw order. Both possible winners may be in flight at once.
Init == /\ epoch = 1 /\ revision = 0 /\ winner = 0
        /\ pending = {} /\ live = {} /\ applied = {} /\ invalid = FALSE /\ step = 0
Propose(w) ==
    LET m == <<epoch, revision, w>> IN
    /\ pending' = pending \cup {m}
    /\ live' = live \cup {m}
    /\ UNCHANGED <<epoch, revision, winner, applied, invalid>>
Move == /\ epoch' = epoch + 1 /\ live' = {}
        /\ UNCHANGED <<revision, winner, pending, applied, invalid>>
Correct == /\ winner # 0 /\ winner' = 3 - winner
           /\ revision' = revision + 1 /\ live' = {}
           /\ UNCHANGED <<epoch, pending, applied, invalid>>
\* Leave messages in flight so a lost reply can cause any number of retries.
\* The independent live set tracks proposals since the last edit or transfer.
Deliver(m) ==
    /\ UNCHANGED <<epoch, pending>>
    /\ IF m[1] = epoch /\ m[2] = revision
       THEN /\ revision' = revision + 1 /\ winner' = m[3] /\ live' = {}
            /\ applied' = applied \cup {m}
            /\ invalid' = (m \notin live \/ m \in applied)
       ELSE /\ UNCHANGED <<revision, winner, live, applied>>
            /\ invalid' = (m \in live)
Next == IF step < Limit
        THEN /\ step' = step + 1
             /\ (Move \/ Correct \/ (\E w \in 1..2 : Propose(w))
                 \/ (\E m \in pending : Deliver(m)))
        ELSE UNCHANGED <<epoch, revision, winner, pending, live, applied, invalid, step>>
OnlyLiveProposals == ~invalid
OneResultPerReview == \A a,b \in applied : a[2] = b[2] => a = b
CurrentWinner == \A m \in applied : m[2] + 1 = revision => winner = m[3]
====
