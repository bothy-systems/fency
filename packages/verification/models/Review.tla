---- MODULE Review ----
EXTENDS Naturals
CONSTANT Limit
VARIABLES revision, loaded, response, step
\* PREV caches the bout revision. Writes from the other desk advance it.
Init == revision = 1 /\ loaded = 0 /\ response = "none" /\ step = 0
Load == /\ loaded' = revision /\ response' = "none" /\ UNCHANGED revision
Correct == /\ revision' = revision + 1 /\ response' = "none" /\ UNCHANGED loaded
End == /\ loaded # 0
       /\ UNCHANGED loaded
       /\ IF loaded = revision
           THEN /\ response' = "ACK" /\ revision' = revision + 1
           ELSE /\ response' = "NAK" /\ UNCHANGED revision
Next == IF step < Limit THEN /\ step' = step + 1 /\ (Load \/ Correct \/ End)
        ELSE UNCHANGED <<revision, loaded, response, step>>
NoStaleCommit == response = "ACK" => revision = loaded + 1
RejectOnlyChanged == response = "NAK" => revision > loaded
====
