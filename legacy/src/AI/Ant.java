package AI;

import java.awt.Color;
import java.awt.Point;

public class Ant {

	private static Ant ant;
	private static DNA dna;
	private Point location;

	private Ant() {
		dna = DNA.instance();
		location = new Point();
	}

	public static Ant instance() {
		if (ant == null) {
			ant = new Ant();
		}
		return ant;
	}

	public void initDNA(double[] strand) {
		dna.init(strand);
	}

	public double[] getDNAStrand() {
		return dna.getStrand();
	}

	public double getSensingRange() {
		return (Double) dna.getDNAExpresion(Phenotype.SensingRange);
	}

	public void setDNAExpression(Phenotype type, double value) {
		dna.setDNAExpression(type, value);
	}

	public Object getDNAExpresion(Phenotype type) {
		return dna.getDNAExpresion(type);
	}

	public Point getLocation() {
		location.setLocation(getXPos(), getYPos());
		return location.getLocation();
	}

	public Point getColonyLocation() {
		return this.getColony().getItemLocation();
	}

	public AntHill getColony() {
		return AntHill.getColony(this.getColonyID());
	}

	public Point getClosestFoodLocation() {
		return this.getColony().getClosestFoodLocation(getLocation())
				.getItemLocation();
	}

	public double getHealth() {
		return ((Double) dna.getDNAExpresion(Phenotype.Health));
	}

	public void increaseHealth(int value) {
		double health = getHealth() + value;
		dna.setDNAExpression(Phenotype.Health, health);
	}

	public void attackedBy(Collidable attacker, double value) {
		getColony().addEnemy(attacker);
		decreaseHealth(value);
	}

	private void decreaseHealth(double value) {
		double health = getHealth() - value;
		dna.setDNAExpression(Phenotype.Health, health);
	}

	public double getID() {
		return (Double) dna.getDNAExpresion(Phenotype.Id);
	}

	public double getLifeSpan() {
		return (Double) dna.getDNAExpresion(Phenotype.LifeSpan);
	}

	public void increaseLifeSpan(double day) {
		dna.setDNAExpression(Phenotype.LifeSpan, getLifeSpan() + day);
	}

	public double getColonyID() {
		return (Double) dna.getDNAExpresion(Phenotype.ColonyId);
	}

	public String getDangerResponse() {
		return (String) dna.getDNAExpresion(Phenotype.DangerResponse);
	}

	public Color getColor() {
		Color c = (Color) dna.getDNAExpresion(Phenotype.Color);
		return c;
	}

	public boolean isMale() {
		return ("Male".equals((String) dna.getDNAExpresion(Phenotype.Sex)));
	}

	public double getXPos() {
		return (Double) dna.getDNAExpresion(Phenotype.Xpos);
	}

	public int getXIntPos() {
		return (int) getXPos();
	}

	public double getYPos() {
		return (Double) dna.getDNAExpresion(Phenotype.Ypos);
	}

	public int getYIntPos() {
		return (int) getYPos();
	}

	public double getSize() {
		return (Double) dna.getDNAExpresion(Phenotype.Size);
	}

	public double getSpeed() {
		// return getSize()*3.5;
		return (Double) dna.getDNAExpresion(Phenotype.Speed);
	}

	public double getAngleTowards(int x, int y) {
		double angleInDeg = 0;
		try {
			angleInDeg = Math.atan2((y - getYPos()), (x - getXPos()));
			angleInDeg = Math.toDegrees(angleInDeg);
			// System.out.println("Found angle:" + angleInDeg);
		} catch (ArithmeticException e) {
		}
		return angleInDeg;
	}

	public void simulate(Collidable doer) {
		if (isAlive()) {
			increaseLifeSpan(1);
			Action action;
			int priorityIndex = 0;
			while (priorityIndex < dna.getNumberOfActions()) {
				action = dna.getAction(priorityIndex++).instance(doer);
				action.performAction();
				if (!action.actionCompleted()) {
					break;
				}
			}
			move();
		}
	}

	private void moveRandom() {
		setDirection(randomDirection());
		move();
	}

	public double randomDirection() {
		int flip = 1;
		if (AIConstatns.randomness.nextBoolean()) {
			flip *= -1;
		}
		return getDirection() + (AIConstatns.randomness.nextInt(15) * flip);

	}

	public void move() {
		moveAngle(getDirection(), getSpeed());
	}

	public Point anticipateMove(double distance) {
		double angleInDeg = getDirection();
		int x = (int) (distance * Math.cos(angleInDeg));
		int y = (int) (distance * Math.sin(angleInDeg));
		return new Point(getXIntPos() + x, getYIntPos() + y);
	}

	public void moveAngle(double angleInDeg, double distance) {
		angleInDeg = Math.toRadians(angleInDeg % 360);
		moveX((int) (distance * Math.cos(angleInDeg)));
		moveY((int) (distance * Math.sin(angleInDeg)));
	}

	public void moveX(int distance) {
		setXPos(getXPos() + distance);
	}

	public void moveY(int distance) {
		setYPos(getYPos() + distance);
	}

	public void setXPos(double x) {
		// Cannot move outside of screen
		if (x >= Display.screenSize.getWidth() - 10) {
			x = Display.screenSize.getWidth() - 11;
			setRandomOppositeDirection();
		} else if (x <= 5) {
			x = 6;
			setRandomOppositeDirection();
		}
		dna.setDNAExpression(Phenotype.Xpos, (int) x);
	}

	private void setRandomOppositeDirection() {
		setDirection(getDirection() + 180 + AIConstatns.randomness.nextInt(181));
	}

	public void setYPos(double y) {
		// Cannot move outside of screen
		if (y >= Display.screenSize.getHeight() - 10) {
			y = Display.screenSize.getHeight() - 11;
			setRandomOppositeDirection();
		} else if (y <= 5) {
			y = 6;
			setRandomOppositeDirection();
		}
		dna.setDNAExpression(Phenotype.Ypos, (int) y);
	}

	public double getDirection() {
		return (Double) dna.getDNAExpresion(Phenotype.Direction);
	}

	public void setDirection(Point p) {
		setDirection(getAngleTowards(p.x, p.y));
	}

	public void setDirection(double direction) {
		dna.setDNAExpression(Phenotype.Direction, direction);
	}

	public boolean isAlive() {
		return (((Double) dna.getDNAExpresion(Phenotype.Health)) > 0);
	}

	public boolean isHungary() {
		return (getHealth() < 20);
	}

	public void doCollisionResponse(Collidable doer, Collidable collidedWith) {
		Response response;
		int priorityIndex = 0;
		while (priorityIndex < dna.getNumberOfResponses()) {
			response = dna.getRepsonse(priorityIndex++).instance(doer,
					collidedWith);
			response.respond();
			// System.out.println("Response: " + response.toString());
			if (!response.anotherResponseAllowed()) {
				break;
			}
		}
	}
}
