package AI;

import java.awt.Color;
import java.awt.Graphics;
import java.awt.Point;
import java.util.ArrayList;
import java.util.HashMap;

import AI.Utils.Utils;

public class AntHill implements Collidable {

	private static Display display = Display.instance();
	private static Ant ant = Ant.instance();
	private int health, newHealth;
	private double id;
	private Color color;
	private Point location;
	private int antHillSize;
	private ArrayList<Collidable> ants;
	private ArrayList<Collidable> antsRemoveList;
	private ArrayList<Collidable> foodLocations;
	private ArrayList<Collidable> removeFoodLocations;
	private ArrayList<Collidable> enemiesList;
	private ArrayList<Collidable> removeEnemiesList;

	private static HashMap<Double, AntHill> colonies;

	public AntHill(int health, Color color, double x, double y, int size) {
		super();
		if (colonies == null) {
			colonies = new HashMap<Double, AntHill>();
		}
		this.id = AIConstatns.getId();
		this.health = health;
		this.newHealth = 0;
		this.color = color;
		this.location = new Point();
		this.location.setLocation(x, y);
		this.antHillSize = size;
		this.ants = new ArrayList<Collidable>();
		this.antsRemoveList = new ArrayList<Collidable>();
		this.foodLocations = new ArrayList<Collidable>();
		this.removeFoodLocations = new ArrayList<Collidable>();
		this.enemiesList = new ArrayList<Collidable>();
		this.removeEnemiesList = new ArrayList<Collidable>();
		display.addNewDisplayableObject(this);
		colonies.put(id, this);

	}

	public static HashMap<Double, AntHill> getColonies() {
		return colonies;
	}

	public static AntHill getColony(double id) {
		return colonies.get(id);
	}

	public Color getColor() {
		return color;
	}

	public Point getItemLocation() {
		return location;
	}

	public int getAntHillSize() {
		return antHillSize;
	}

	public int getAntCount() {
		return ants.size();
	}

	public int getEnemyCount() {
		return enemiesList.size();
	}

	@Override
	public double getId() {
		return id;
	}

	@Override
	public void injure(Collidable attacker, double value) {
		addEnemy(attacker);
		health -= value;
	}

	@Override
	public boolean isDanger(Collidable c) {
		return enemiesList.contains(c);
	}

	public boolean isAlive() {
		return (health > 0);
	}

	public void addEnemy(Collidable e) {
		if (!enemiesList.contains(e) && !ants.contains(e)) {
			enemiesList.add(e);
		}
	}

	@Override
	public boolean isFriend(Collidable c) {
		boolean friend = true;
		// If c is in my list of ants
		friend &= (ants.contains(c));
		// If c is ant of my Color
		if(c.getType().equals(CollidableType.Ant)){
		AntDisplayableObject ant = (AntDisplayableObject) c;
		friend  &= ant.getAnt().getColor().equals(getColor());
		}
		return friend;
	}

	public void removeFoodLocation(Collidable f) {
		foodLocations.remove(f);
	}

	public void addFoodLocation(Collidable f) {
		if (!foodLocations.contains(f)) {
			foodLocations.add(f);
		}
	}

	public Point getNearestAntLocation(Collidable me) {
		Point closestLocation = null;
		double maxDistance = Double.MAX_VALUE;
		Point myLocation = me.getItemLocation();
		double myID = me.getId();
		for (Collidable ant : ants) {
			// Cannot compare to yourself
			if (ant.getId() != myID) {
				Point location = ant.getItemLocation();
				double distance = Utils.instance().getDistance(myLocation,
						location);
				if (distance < maxDistance) {
					closestLocation = location;
					maxDistance = distance;
				}
			}
		}
		return closestLocation;
	}

	public Point getNearestEnemyLocation(Collidable me) {
		Point closestLocation = null;
		double maxDistance = Double.MAX_VALUE;
		Point myLocation = me.getItemLocation();
		double myID = me.getId();
		for (Collidable enemy : enemiesList) {
			// Cannot compare yourself
			if (enemy.getId() != myID) {
				Point location = enemy.getItemLocation();
				double distance = Utils.instance().getDistance(myLocation,
						location);
				if (distance < maxDistance) {
					closestLocation = location;
					maxDistance = distance;
				}
			}
		}
		return closestLocation;
	}

	public Collidable getClosestFoodLocation(Point p) {
		// Find closest food location
		Collidable closestFood = null;
		double maxDistance = Double.MAX_VALUE;
		for (Collidable f : foodLocations) {
			double distance = Utils.instance().getDistance(p,
					f.getItemLocation());
			if (distance < maxDistance && f.isAlive()) {
				closestFood = f;
				maxDistance = distance;
			}
		}
		return closestFood;
	}

	public int getFoodLocationsCount() {
		return foodLocations.size();
	}

	public void addAnt(double[] antDNA) {
		// Make copy of antDNA to add
		double[] dnaCopy = new double[antDNA.length]; // initial ant with
		System.arraycopy(antDNA, 0, dnaCopy, 0, antDNA.length);
		AntDisplayableObject ant = new AntDisplayableObject(dnaCopy);
		ants.add(ant);
		display.addNewDisplayableObject(ant);
	}

	public void removeAnt(Collidable ant) {
		antsRemoveList.add(ant);
		display.removeObject(ant);
	}

	private void removeAnts(ArrayList<Collidable> ants) {
		ants.removeAll(ants);
	}

	public void simulate() {
		// Remove dead enemies
		for (Collidable e : enemiesList) {
			if (!e.isAlive()) {
				removeEnemiesList.add(e);
			}
		}
		enemiesList.removeAll(removeEnemiesList);
		removeEnemiesList.clear();
		// Remove dead Food
		for (Collidable f : foodLocations) {
			if (!f.isAlive()) {
				removeFoodLocations.add(f);
			}
		}
		foodLocations.removeAll(removeFoodLocations);
		removeFoodLocations.clear();
		// Remove dead ants
		removeAnts(antsRemoveList);
		antsRemoveList.clear();
	}

	@Override
	public void colided(Collidable c) {
		// Ant Hills takes health from food
		try {
			Food food = (Food) c;
			health += food.getHealth();
			newHealth = 75;
			// System.out.println(this.toString()+" Health: "+health);
			food.newPea();
		} catch (ClassCastException ce) {

		}
	}

	@Override
	public int getItemSize() {
		return antHillSize * 2;
	}

	@Override
	public CollidableType getType() {
		return CollidableType.AntHill;
	}

	@Override
	public String toString() {
		return String.format(
				"Ant Hill (%.0f) Color[r=%d,g=%d,b=%d] Location (%.0f,%.0f)",
				getId(), getColor().getRed(), getColor().getGreen(), getColor()
						.getBlue(), getItemLocation().getX(), getItemLocation()
						.getY());
	}

	@Override
	public void paint(Graphics g) {
		if (isAlive()) {
			simulate();
			g.setColor(Color.orange.darker());
			int offset = getItemSize() / 2;
			g.fillArc(location.x - offset, location.y - offset, antHillSize,
					antHillSize, 0, 360);
			g.setColor(color);
			g.drawArc(location.x - offset, location.y - offset, antHillSize,
					antHillSize, 0, 360);
			g.drawArc(location.x - offset - 1, location.y - offset - 1,
					antHillSize + 2, antHillSize + 2, 0, 360);
			if (newHealth > 0) {
				g.setColor(Color.white);
				g.fillRect(location.x - offset - 5, location.y - offset - 5,
						80, 15);
				g.setColor(Color.black);
				g.drawString("Health: " + health, location.x - offset + 5,
						location.y - offset + 5);
				newHealth--;
			}
		}
	}
}
