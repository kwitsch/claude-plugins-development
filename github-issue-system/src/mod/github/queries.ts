/** The viewer's open bug/enhancement issues with comments and open closing PRs, oldest first. */
export const ISSUES_QUERY = "query($owner:String!,$name:String!,$login:String!){repository(owner:$owner,name:$name){issues(states:OPEN,first:100,filterBy:{createdBy:$login,labels:[\"bug\",\"enhancement\"]},orderBy:{field:CREATED_AT,direction:ASC}){nodes{number title url body createdAt labels(first:20){nodes{name}} comments(last:100){nodes{author{login} body createdAt}} closedByPullRequestsReferences(first:10,includeClosedPrs:false){nodes{number state}}}}}}";

/** One PR: the merge-gate fields, the reviews with body and url, the head commit's date and check rollup (no review threads). */
export const PR_QUERY = "query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){pullRequest(number:$n){number url state isDraft mergeable headRefName headRefOid author{login} closingIssuesReferences(first:10){nodes{number}} reviews(last:100){nodes{author{login} state body url commit{oid}}} commits(last:1){nodes{commit{committedDate statusCheckRollup{contexts(first:100){nodes{__typename ...on CheckRun{name status conclusion} ...on StatusContext{context state}}}}}}}}}}";

/** The viewer's last 20 closed issues with their comments (claim markers), for the cleanup sweep. */
export const CLOSED_QUERY = "query($owner:String!,$name:String!,$login:String!){repository(owner:$owner,name:$name){issues(states:CLOSED,last:20,filterBy:{createdBy:$login},orderBy:{field:UPDATED_AT,direction:ASC}){nodes{number comments(last:100){nodes{author{login} body createdAt}}}}}}";
