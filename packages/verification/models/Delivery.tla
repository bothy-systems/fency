---- MODULE Delivery ----
EXTENDS Naturals, FiniteSets
CONSTANT N
VARIABLES seen, live
\* Entry 2 corrects 1. Entries 3..N are concurrent writes to the same key.
Init == seen = {} /\ live = {}
Deliver(i) ==
    /\ seen' = seen \cup {i}
    /\ live' = IF i = 2 THEN (live \ {1}) \cup {2}
                ELSE IF i = 1 /\ 2 \in seen THEN live ELSE live \cup {i}
Next == \E i \in 1..N : Deliver(i)
ConflictPreserved == live = (IF 2 \in seen THEN seen \ {1} ELSE seen)
====
