---- MODULE Handoff ----
EXTENDS Naturals
VARIABLES owner, accepted, writes, step
CONSTANT Limit
\* A valid result is pending on both desks. A transfer is one-way.
Init == owner = 1 /\ accepted = 0 /\ writes = 0 /\ step = 0
Move == /\ owner' = 2
        /\ UNCHANGED <<accepted, writes>>
End(p) ==
    IF p = owner /\ accepted = 0
    THEN /\ accepted' = p /\ writes' = writes + 1 /\ UNCHANGED owner
    ELSE UNCHANGED <<owner, accepted, writes>>
Next == IF step < Limit
        THEN /\ step' = step + 1
             /\ (Move \/ End(1) \/ End(2))
        ELSE UNCHANGED <<owner, accepted, writes, step>>
CommitOnce == writes = (IF accepted = 0 THEN 0 ELSE 1)
NoEarlySecond == accepted = 2 => owner = 2
====
