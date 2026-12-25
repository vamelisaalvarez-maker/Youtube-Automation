# L01: How Much Can You Pay Yourself When Income Is Uneven?

Status: script draft, waiting for your read-through. Nothing has been recorded.

- **Lines that start with `>` are read aloud.** Everything else is direction.
- Times come from the word count at 145 words a minute plus short pauses. Run `python3 tools/studio.py check` after you edit.
- All figures are made up for the example and match `production/assets/pay-yourself-planner.xlsx`.

## 1. Hook
Time: 0:00 to 0:24

Visual: twelve uneven bars on a plain background. A flat line drops across them at $2,350. The August balance falls to $75 and turns coral.
On screen: "Average month: $2,350" then "August: $75 left"
Sound: one soft low note on $75. No music under the first line.

> This business has two thousand three hundred and fifty dollars available in an average month. So the owner takes exactly that, every month. By August there are seventy-five dollars left in the account.

> The average was right. The plan still nearly failed. I'll show you why, and then we'll build a sheet that finds a number that holds.

## 2. What you will have at the end
Time: 0:24 to 0:56

Visual: the finished planner, slow push in on "Level pay limit", then the "Late invoice" tab.
On screen: "One number. One stress test."

> By the end you'll have one number: the most you could pay yourself every month without the account dropping below a line you choose. Then we'll make one client pay late and see what happens to it.

> Every figure here is made up, so you can follow along. The template is linked in the description, and it's free. This is about planning, not tax advice. Your tax rate and rules depend on where you live.

## 3. Start with money you can use
Time: 0:56 to 1:47

Visual: screen recording. An empty sheet with the headings Month, Money in, Business costs, Tax set-aside, Available. Type January's row live, then fill down.
On screen: "4,200 − 300 − 1,050 = 2,850"

> Start with twelve months down the side. In the next column goes the money that actually arrives in each month. The date on the invoice doesn't matter here. The day it lands does.

> January brings in four thousand two hundred. Take off three hundred for business costs. Then take off a share for tax. I'm using twenty-five percent because it makes the example easy, so please don't copy it. Use the rate that fits you.

> That leaves two thousand eight hundred and fifty that January can really give you. Do the same for each month.

> Now look down the column. The best month has four thousand nine hundred and fifty. The worst has three hundred and seventy-five. Same person, same work, same year.

## 4. Two rules people reach for
Time: 1:47 to 2:47

Visual: split screen. Left card "Pay the average", right card "Pay the lowest month". Each fills with its result.
On screen: left "$2,350 a month, lowest balance $75". Right "$375 a month, $25,700 left at year end"

> There are two common ways to turn that column into pay. The first is to take the average. Add up the year, divide by twelve, and you get two thousand three hundred and fifty.

> The account starts the year with two thousand in it. Say you never want it under one thousand. That's your floor. Pay the average, and the balance goes under the floor in April, in May, and again in August, when it hits seventy-five dollars.

> The second rule is to live on your lowest month. That's three hundred and seventy-five dollars. It's safe, and it's no help with the rent. By December this account would hold twenty-five thousand seven hundred dollars that you never paid yourself.

> So one rule cuts it too close, and the other one starves you. The number we want sits between them, and we can calculate it.

## 5. Why the average fails
Time: 2:47 to 3:21

Visual: the same twelve bars. They reorder so the good months come first, and the balance line stays high. Then they reorder with weak months first, and the line dives.
On screen: "Same total. Different order."

> Here's the part the average hides. It tells you how much came in. It says nothing about when.

> Put the strong months first, and the average works, because you've built a cushion before the weak months arrive. Put the weak months first, and the same average empties the account. The total hasn't changed. Only the order has.

> So we need to ask a better question. At every point in the year, how much could I have taken out so far?

## 6. Build the number
Time: 3:21 to 4:47

Visual: screen recording with the formula bar enlarged. Build column F, then column G. Highlight the lowest value in G.
On screen: F10 `=SUM(E$10:E10)`, then G10 `=($B$3-$B$4+F10)/ROWS(F$10:F10)`, then `=MAX(0,MIN(G10:G21))`

> Add a running total. In F ten, type equals sum, E dollar ten, colon, E ten. The dollar sign pins the first row, so when you fill down, each month adds itself to everything before it.

> Next comes the column that does the work. Take your opening balance, subtract your floor, and add the running total. That's all the money you could have used by that month. Now divide it by the number of months so far.

> For January that gives three thousand eight hundred and fifty. By April, it's down to two thousand two hundred and ninety-four. Each row answers one question: if I paid myself the same amount every month up to here, how high could it go?

> The year is only as strong as its tightest point, so we want the smallest number in that column. That's August, at two thousand two hundred and thirty-four dollars.

> Now test it. Put two thousand two hundred and thirty-four in the pay box, and the lowest balance all year is just over one thousand. The floor holds.

> Compare that with the average. The difference is a hundred and sixteen dollars a month. That small gap is what separates holding your floor from having seventy-five dollars left.

## 7. Make one client pay late
Time: 4:47 to 5:53

Visual: "Late invoice" tab. Type 3, 3,000 and 2 into the yellow cells. The chart redraws and April drops below zero in coral.
On screen: "March invoice, paid in May" then "April: −$1,011" then "New limit: $1,731"
Sound: a single paper slide as the invoice moves.

> So far, we've assumed that everybody pays on time. Let's break that.

> In March, three thousand dollars of the income comes from one invoice. Suppose that client pays in May instead. Nobody has cancelled anything, and the year's total is exactly the same.

> Keep paying yourself two thousand two hundred and thirty-four, and April ends about one thousand dollars overdrawn.

> To get through that delay and keep your floor, the most you could have paid yourself is one thousand seven hundred and thirty-one. One late payment, two months late, took about five hundred dollars a month off the limit.

> That's why I'd look at both numbers. The first is your limit if things go to plan. The second is your limit if your biggest invoice is late. If you can live on the second one, a late client is annoying. If you can't, you know what to work on: a deposit, a shorter payment term, or a bigger cushion.

## 8. What this cannot tell you
Time: 5:53 to 6:30

Visual: plain card with three short lines, appearing one at a time.
On screen: "Only counts what you enter" / "Next year won't match last year" / "Update it monthly"

> There are limits to this. The sheet only knows what you type in. If you add work that isn't agreed yet, the number will be too high. If you forget a yearly bill, it'll be too high as well.

> And next year won't arrive in the same order as last year. So use the income you reasonably expect, leave out the maybes, and replace the guesses with real figures at the end of each month. It takes about ten minutes, and the limit moves with you.

## 9. Your next step
Time: 6:30 to 7:02

Visual: planner on the left with four yellow cells pulsing once, end-screen space on the right.
On screen: "1. Balance  2. Floor  3. Twelve months  4. One late invoice"

> Here's what to do today. Open the template and make a copy. Enter your balance, choose your floor, and fill in twelve months. Then move your biggest invoice two months later, and write down both numbers.

> If one number surprises you, tell me which month caused it. You don't need to share the amounts. And if late payments are your problem, the next video works out what a slow client really costs you. I'll see you there.
