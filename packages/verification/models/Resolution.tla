---- MODULE Resolution ----
EXTENDS Naturals
\* Writers 1 and 2 fence offline. A reviewer observes both tips, then
\* supersedes both. Each desk may learn any entry first, including the review.
CONSTANT Limit
VARIABLES seen, live, step
Init == /\ seen = [d \in 1..2 |-> {}] /\ live = seen /\ step = 0
Deliver(d,i) ==
    /\ seen' = [seen EXCEPT ![d] = @ \cup {i}]
    /\ live' = [live EXCEPT ![d] = IF i = 3 THEN {3}
                                    ELSE IF 3 \in @ THEN @ ELSE @ \cup {i}]
Next == IF step < Limit
        THEN /\ step' = step + 1
             /\ \E d \in 1..2, i \in 1..3 : Deliver(d,i)
        ELSE UNCHANGED <<seen, live, step>>
NoResurrection == \A d \in 1..2 : live[d] = (IF 3 \in seen[d] THEN {3} ELSE seen[d])
Converged == seen[1] = seen[2] => live[1] = live[2]
====
